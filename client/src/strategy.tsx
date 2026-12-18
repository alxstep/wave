import { tr } from "./i18n.ts";
import { Ticket } from "./paper";
import { useState } from "react";
import { create } from "zustand";
import { X, Plus } from "lucide-react";
import {
  useDesk,
  Panel,
  Num,
  fmt,
  signed,
  Metric,
  set,
  date,
  empty,
  notify,
  tone,
} from "./core";
import { useMarket, type Contract, type Market } from "./market";
import { summary, bs, iv, days, usable, payoff, type Leg } from "./finance";
import { Plot } from "./plot";
type Draft = { key: string; exp: string; legs: Leg[] };
export const draft = create<Draft>(() => ({ key: "", exp: "", legs: [] }));
export const makeKey = (m: Market) =>
  [m.symbol, m.source, m.spot, m.sim ? "sim" : m.chain[0]?.received_at].join(
    "/",
  );
export function openTrade(m: Market, legs: Leg[]) {
  draft.setState({ key: makeKey(m), exp: legs[0].c.expiration, legs });
  location.hash = "strategy";
}
export const dollars = (n: number) =>
  Number.isFinite(n) ? fmt(n) + " $" : "∞";
const patterns: Record<string, [string, number, number][]> = {
  "Long Call": [["C", 0, 1]],
  "Long Put": [["P", 0, 1]],
  "Bull Call": [
    ["C", 0, 1],
    ["C", 2, -1],
  ],
  "Bear Put": [
    ["P", 0, 1],
    ["P", -2, -1],
  ],
  "Bull Put": [
    ["P", -1, -1],
    ["P", -2, 1],
  ],
  "Bear Call": [
    ["C", 1, -1],
    ["C", 2, 1],
  ],
  Straddle: [
    ["C", 0, 1],
    ["P", 0, 1],
  ],
  Strangle: [
    ["C", 1, 1],
    ["P", -1, 1],
  ],
  "Iron Condor": [
    ["P", -2, 1],
    ["P", -1, -1],
    ["C", 1, -1],
    ["C", 2, 1],
  ],
  "Iron Butterfly": [
    ["P", -2, 1],
    ["P", 0, -1],
    ["C", 0, -1],
    ["C", 2, 1],
  ],
  "Ratio Spread": [
    ["C", 0, 1],
    ["C", 1, -2],
  ],
};
export function Strategy() {
  const m = useMarket(),
    key = makeKey(m),
    d = draft(),
    { fee, div, rate } = useDesk();
  const [shift, shock] = useState(0),
    [elapsed, tick] = useState(0),
    [delta, bump] = useState(0);
  const validDates = m.dates.filter(
    (x) => days(x) > 0 && m.chain.some((c) => c.expiration === x && usable(c)),
  );
  const exp =
    key === d.key && validDates.includes(d.exp) ? d.exp : validDates[0];
  if (!m.spot || !exp || !days(exp))
    return empty(
      tr(
        "Bars and an unexpired option chain are required. Check the date range and source.",
      ),
    );
  const chain = m.chain.filter((c) => c.expiration === exp && usable(c)),
    ks = [...new Set(chain.map((c) => c.strike))].sort((a, b) => a - b);
  if (!ks.length) return empty(tr("No standard two-sided quotes marked ok."));
  const atm = ks.reduce(
    (j, k, i) => (Math.abs(k - m.spot) < Math.abs(ks[j] - m.spot) ? i : j),
    0,
  );
  function build(name: string) {
    return patterns[name].map(([side, j, n]) => ({
      c: chain.find((c) => c.strike === ks[atm + j] && c.right === side)!,
      n,
    }));
  }
  const legs =
    d.key === key && d.exp === exp
      ? d.legs
      : build("Bull Call").every((x) => x.c)
        ? build("Bull Call")
        : [{ c: chain[0], n: 1 }];
  const update = (legs: Leg[]) => draft.setState({ key, legs, exp });
  const spot = m.spot,
    life = days(exp),
    t = life / 365,
    r = rate / 100,
    q = div / 100,
    stats = summary(legs, fee);
  const vols = legs.map(({ c }) => iv(spot, c, t, r, q));
  const greeks = legs.map(({ c }, i) =>
    vols[i] ? bs(spot, c.strike, t, vols[i]!, r, q, c.right) : null,
  );
  const valid = vols.every((v) => v !== null);
  const theo = (s: number) =>
    legs.reduce(
      (a, { c, n }, i) =>
        a +
        n *
          c.multiplier *
          bs(
            s,
            c.strike,
            Math.max(0, life - elapsed) / 365,
            Math.max(0.001, vols[i]! + shift / 100),
            r,
            q,
            c.right,
          ).price,
      -stats.cost,
    );
  const width = Math.max(
    spot * 0.04,
    ((Math.abs(delta) * spot) / 100) * 1.2,
    ...legs.map((l) => Math.abs(l.c.strike - spot) * 1.6),
    ...stats.roots.map((v) => Math.abs(v - spot) * 1.2),
  );
  const lower = Math.max(0, spot - width);
  const x = Array.from(
    new Set([
      ...Array.from(
        { length: 161 },
        (_, i) => lower + ((spot + width - lower) * i) / 160,
      ),
      ...legs.map((l) => l.c.strike),
      ...stats.roots,
    ]),
  ).sort((a, b) => a - b);
  const greeksNames = ["delta", "gamma", "theta", "vega", "rho"] as const;
  return (
    <div className="stack">
      <Panel
        title={m.symbol + " · " + fmt(spot) + " $"}
        tools={
          <>
            <select
              aria-label={tr("Expiration")}
              value={exp}
              onChange={(e) => {
                draft.setState({ key, legs: [], exp: e.target.value });
                tick(0);
              }}
            >
              {validDates.map((d) => (
                <option key={d} value={d}>
                  {date(d)}
                </option>
              ))}
            </select>
            <button onClick={() => update([])}>{tr("Clear")}</button>
          </>
        }
      >
        <div className="bar padded">
          {Object.keys(patterns).map((name) => (
            <button
              key={name}
              disabled={build(name).some((x) => !x.c)}
              onClick={() => update(build(name))}
            >
              {name}
            </button>
          ))}
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  tr("Side"),
                  tr("Contract"),
                  tr("Qty"),
                  tr("Price"),
                  "IV",
                  ...greeksNames,
                  "",
                ].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {legs.map(({ c, n }, i) => {
                const edit = (c: Contract, n: number) =>
                  update(legs.map((l, j) => (j === i ? { c, n } : l)));
                return (
                  <tr key={i}>
                    <td>
                      <button className={tone(n)} onClick={() => edit(c, -n)}>
                        {n > 0 ? tr("Buy") : tr("Sell")}
                      </button>
                    </td>
                    <td>
                      <select
                        value={c.contract}
                        onChange={(e) =>
                          edit(
                            chain.find((x) => x.contract === e.target.value)!,
                            n,
                          )
                        }
                      >
                        {chain.map((o) => (
                          <option key={o.contract} value={o.contract}>
                            {o.right} {o.strike}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <input
                        aria-label={tr("Count")}
                        style={{ width: 72 }}
                        type="number"
                        min={1}
                        max={100}
                        value={Math.abs(n)}
                        onChange={(e) =>
                          edit(
                            c,
                            Math.sign(n) *
                              Math.min(
                                100,
                                Math.max(1, Math.floor(+e.target.value)),
                              ),
                          )
                        }
                      />
                    </td>
                    <td>{fmt(n > 0 ? c.ask : c.bid)}</td>
                    <td>{vols[i] ? fmt(vols[i]! * 100) + "%" : "—"}</td>
                    {greeksNames.map((g) => (
                      <td key={g}>{fmt(greeks[i]?.[g], 4)}</td>
                    ))}
                    <td>
                      <button
                        onClick={() => update(legs.filter((_, j) => j !== i))}
                      >
                        <X />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="bar padded">
          <button
            disabled={legs.length >= 12}
            onClick={() =>
              update([
                ...legs,
                { c: chain.find((c) => c.strike === ks[atm])!, n: 1 },
              ])
            }
          >
            <Plus /> {tr("Add leg")}{" "}
          </button>
          <div className="right" />
          <small>
            {tr("Entry at ask / bid ·")} {Math.ceil(life)} {tr("days ·")}{" "}
            {date(m.latest!.event_at)} → {date(exp)}
          </small>
        </div>
      </Panel>
      {legs.length > 0 && (
        <>
          <Panel
            title={tr("Position profile")}
            tools={<small>{tr("At expiration · USD")}</small>}
          >
            <div className="metrics">
              <Metric
                label={stats.cost >= 0 ? tr("Debit") : tr("Credit")}
                value={dollars(Math.abs(stats.cost))}
              />
              <Metric
                label={tr("Max profit")}
                cls="gain"
                value={dollars(stats.profit)}
              />
              <Metric
                label={tr("Max loss")}
                cls="loss"
                value={dollars(stats.loss)}
              />
              <Metric
                label={tr("Break-even")}
                value={stats.roots.map((v) => fmt(v)).join(" / ") || "—"}
              />
              <Metric
                label={tr("Scenario P&L")}
                value={valid ? dollars(theo(spot * (1 + delta / 100))) : "—"}
              />
            </div>
            <Plot
              x={x}
              marker={spot * (1 + delta / 100)}
              sets={[
                {
                  title: tr("Expiration"),
                  values: x.map((v) => payoff(legs, v, fee)),
                  color: "var(--accent)",
                },
                ...(valid
                  ? [
                      {
                        title: tr("Scenario"),
                        values: x.map(theo),
                        color: "var(--up)",
                      },
                    ]
                  : []),
              ]}
            />
            <div className="form padded">
              <Num
                label={tr("Price change, %")}
                value={delta}
                min={-30}
                max={30}
                update={bump}
              />
              <Num
                label={tr("IV change, pp")}
                value={shift}
                min={-80}
                max={200}
                update={shock}
              />
              <Num
                label={tr("Days elapsed")}
                value={elapsed}
                min={0}
                max={Math.ceil(life)}
                update={tick}
              />
              <Num
                label={tr("Interest rate, %")}
                step={0.01}
                value={rate}
                min={-10}
                max={50}
                update={(rate) => set({ rate })}
              />
              <Num
                label={tr("Dividend yield, %")}
                step={0.01}
                value={div}
                min={0}
                max={50}
                update={(div) => set({ div })}
              />
              <Num
                label={tr("Entry fee, $ / contract")}
                value={fee}
                step={0.01}
                min={0}
                max={100}
                update={(fee) => set({ fee })}
              />
            </div>
          </Panel>
          {valid && (
            <Panel title={tr("Net Greeks")}>
              <div className="metrics">
                {greeksNames.map((g) => (
                  <Metric
                    key={g}
                    label={g}
                    value={signed(
                      legs.reduce(
                        (a, l, i) => a + l.n * l.c.multiplier * greeks[i]![g],
                        0,
                      ),
                      3,
                    )}
                  />
                ))}
              </div>
            </Panel>
          )}
          <Ticket m={m} legs={legs} />
        </>
      )}
      <p>
        {tr(
          "European Black–Scholes model with continuous dividends. IV uses the midpoint of the spread. A dash indicates no solution. Theta is per day. Vega and rho are per percentage point. The underlying price uses the last selected close. The snapshot time may differ. Early exercise and exit fees are excluded.",
        )}{" "}
      </p>
    </div>
  );
}
