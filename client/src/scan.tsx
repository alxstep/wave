import { tr } from "./i18n.ts";
import { useMemo, useState } from "react";
import { useDesk, Panel, Num, fmt, date, empty, tone, Metric } from "./core";
import { useMarket, type Contract } from "./market";
import { summary, iv, usable, days, cdf, bs, type Leg } from "./finance";
import { openTrade } from "./strategy";
import { Plot } from "./plot";
export function Scanner() {
  const m = useMarket(),
    { fee } = useDesk();
  const [risk, rset] = useState(1200),
    [spread, sset] = useState(12),
    [min, pmin] = useState(0),
    [until, maxD] = useState(100),
    [vol, vset] = useState(24),
    [drift, dset] = useState(5),
    [sort, order] = useState("ev"),
    [side, setSide] = useState("");
  const data = useMemo(() => {
    const out = [] as {
      legs: Leg[];
      name: string;
      loss: number;
      profit: number;
      pop: number;
      ev: number;
      roc: number;
      exp: string;
    }[];
    if (!m.spot) return out;
    const s = m.spot,
      a = vol / 100,
      u = drift / 100;
    for (const exp of m.dates) {
      const life = days(exp),
        t = life / 365;
      if (life <= 0 || life > until) continue;
      for (const right of ["C", "P"] as const) {
        const chain = m.chain
          .filter(
            (x) =>
              x.expiration === exp &&
              usable(x) &&
              x.right === right &&
              ((x.ask! - x.bid!) * 200) / (x.ask! + x.bid!) <= spread,
          )
          .sort((x, y) => x.strike - y.strike);
        for (let i = 0; i < chain.length; i++)
          for (let j = i + 1; j < Math.min(i + 7, chain.length); j++)
            for (const n of [-1, 1]) {
              const legs = [
                { c: chain[i], n },
                { c: chain[j], n: -n },
              ];
              const { loss, profit, roots, cost } = summary(legs, fee);
              if (
                !profit ||
                profit < 0 ||
                !loss ||
                loss > risk ||
                roots.length !== 1
              )
                continue;
              const z =
                (Math.log(roots[0] / s) - (u - (a * a) / 2) * t) /
                (a * Math.sqrt(t));
              const pop = cdf(-n * z) * 100;
              if (pop < min) continue;
              const ev = legs.reduce(
                (x, l) =>
                  x +
                  l.n *
                    100 *
                    bs(s, l.c.strike, t, a, u, 0, right).price *
                    Math.exp(u * t),
                -cost,
              );
              const name =
                (n === 1 ? "Bull " : "Bear ") +
                (right === "C" ? "Call" : "Put");
              out.push({
                legs,
                exp,
                name,
                loss,
                profit,
                pop,
                ev,
                roc: (100 * ev) / loss,
              });
            }
      }
    }
    return out;
  }, [m.chain, m.spot, risk, spread, min, until, vol, drift, fee]);
  const field = sort as "ev" | "pop" | "roc" | "loss";
  const shown = data
    .filter((x) => x.name.includes(side))
    .sort((a, b) => (field === "loss" ? 1 : -1) * (a[field] - b[field]));
  return (
    <div className="stack">
      <Panel
        title={tr("Vertical spreads · ") + m.symbol}
        tools={
          <select
            aria-label={tr("Sort by")}
            value={sort}
            onChange={(e) => order(e.target.value)}
          >
            <option value="ev">{tr("Expected value")}</option>
            <option value="roc">{tr("EV / risk")}</option>
            <option value="pop">{tr("Probability")}</option>
            <option value="loss">{tr("Lowest risk")}</option>
          </select>
        }
      >
        <div className="padded form">
          <Num label={tr("Max risk, $")} min={1} value={risk} update={rset} />
          <Num
            label={tr("Days to expiration")}
            min={1}
            max={1500}
            value={until}
            update={maxD}
          />
          <Num
            label={tr("Max bid/ask spread, %")}
            min={0}
            max={200}
            value={spread}
            update={sset}
          />
          <Num
            label={tr("Min probability, %")}
            min={0}
            max={100}
            value={min}
            update={pmin}
          />
          <Num
            label={tr("Volatility, %")}
            min={1}
            max={300}
            value={vol}
            update={vset}
          />
          <Num
            label={tr("Annual drift, %")}
            min={-100}
            max={100}
            value={drift}
            update={dset}
          />
          <label>
            {tr("Type")}{" "}
            <select value={side} onChange={(e) => setSide(e.target.value)}>
              <option value="">{tr("All")}</option>
              {["Bull Call", "Bull Put", "Bear Call", "Bear Put"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>
        <p>
          {tr(
            "Scans up to six subsequent eligible strikes per leg for one symbol. Expected value and probability of profit use a lognormal scenario with the specified drift and volatility. The underlying price is the last selected close. Entry uses the bid/ask spread and a fee of",
          )}{" "}
          {fmt(fee)} {tr("USD per contract.")}{" "}
        </p>
      </Panel>
      <Panel
        title={tr("Matches · ") + shown.length}
        tools={<small>{tr("Up to 150 results")}</small>}
      >
        {shown.length ? (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  {[
                    tr("Strategy"),
                    tr("Strikes"),
                    tr("Expiration"),
                    tr("Risk, $"),
                    tr("Profit, $"),
                    "P(+)",
                    "EV $",
                    tr("EV / risk"),
                    "",
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.slice(0, 150).map((x, i) => (
                  <tr key={i}>
                    <td>{x.name}</td>
                    <td>{x.legs.map((l) => l.c.strike).join(" / ")}</td>
                    <td>{date(x.exp)}</td>
                    <td>{fmt(x.loss)}</td>
                    <td>{fmt(x.profit)}</td>
                    <td>{fmt(x.pop, 1)}%</td>
                    <td className={tone(x.ev)}>{fmt(x.ev)}</td>
                    <td>{fmt(x.roc, 1)}%</td>
                    <td>
                      <button onClick={() => openTrade(m, x.legs)}>
                        {tr("Inspect")}{" "}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          empty(tr("Check prices, the option chain and your filter limits."))
        )}
      </Panel>
    </div>
  );
}
export function Volatility() {
  const m = useMarket(),
    { rate, div } = useDesk(),
    [side, choose] = useState("C"),
    [selected, select] = useState("");
  const surface = useMemo(
    () =>
      m.chain
        .filter((c) => usable(c) && c.right === side)
        .map((c) => ({
          c,
          v: iv(m.spot, c, days(c.expiration) / 365, rate / 100, div / 100),
        }))
        .filter((x) => x.v !== null)
        .map(({ c, v }) => ({ k: c.strike, d: c.expiration, v: v! * 100 })),
    [m.chain, m.spot, rate, div, side],
  );
  const dates = [...new Set(surface.map((x) => x.d))].sort(),
    strikes = [...new Set(surface.map((x) => x.k))].sort((a, b) => a - b);
  const exp = dates.includes(selected) ? selected : dates[0],
    slice = surface.filter((x) => x.d === exp).sort((a, b) => a.k - b.k);
  const term = dates.map(
    (d) =>
      surface
        .filter((x) => x.d === d)
        .sort((a, b) => Math.abs(a.k - m.spot) - Math.abs(b.k - m.spot))[0],
  );
  const closes = m.bars.slice(-21).map((x) => x.close),
    returns = closes.slice(1).map((x, i) => Math.log(x / closes[i])),
    mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const hv =
    returns.length === 20 && m.frame === "1d"
      ? Math.sqrt(
          (252 * returns.reduce((a, b) => a + (b - mean) ** 2, 0)) / 19,
        ) * 100
      : NaN;
  const atm = term.find((x) => x.d === exp)?.v ?? NaN;
  const vs = surface.map((x) => x.v),
    low = Math.min(...vs),
    high = Math.max(...vs);
  return (
    <div className="stack">
      <Panel
        title={m.symbol + tr(" · Volatility")}
        tools={
          <>
            <select value={side} onChange={(e) => choose(e.target.value)}>
              <option value="C">Call</option>
              <option value="P">Put</option>
            </select>
            <select value={exp || ""} onChange={(e) => select(e.target.value)}>
              {dates.map((x) => (
                <option key={x} value={x}>
                  {date(x)}
                </option>
              ))}
            </select>
          </>
        }
      >
        <div className="metrics">
          <Metric label={tr("Near-ATM IV, %")} value={fmt(atm)} />
          <Metric label={tr("20-day HV, %")} value={fmt(hv)} />
          <Metric label={tr("IV − HV, pp")} value={fmt(atm - hv)} />
          <Metric label={tr("IV points")} value={vs.length} />
        </div>
      </Panel>
      {vs.length ? (
        <>
          <div className="pair">
            <Panel title={tr("Volatility smile")}>
              <Plot
                x={slice.map((x) => x.k)}
                marker={m.spot}
                zero={false}
                sets={[
                  {
                    title: tr("IV by strike, %"),
                    color: "var(--accent)",
                    values: slice.map((x) => x.v),
                  },
                ]}
              />
            </Panel>
            <Panel title={tr("Term structure")}>
              {term.length > 1 ? (
                <Plot
                  x={term.map((x) => Math.ceil(days(x.d)))}
                  zero={false}
                  sets={[
                    {
                      title: tr("ATM IV by days to expiration, %"),
                      color: "var(--up)",
                      values: term.map((x) => x.v),
                    },
                  ]}
                />
              ) : (
                empty(tr("Two expirations are required for comparison"))
              )}
            </Panel>
          </div>
          <Panel
            title={tr("IV surface · %")}
            tools={
              <small>
                {tr("From")} {fmt(low)} {tr("to")} {fmt(high)}
              </small>
            }
          >
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>{tr("Strike")}</th>
                    {dates.map((d) => (
                      <th key={d}>{date(d)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {strikes.map((k) => (
                    <tr key={k}>
                      <td>{fmt(k)}</td>
                      {dates.map((d) => {
                        let v = surface.find((x) => x.k === k && x.d === d)?.v;
                        return (
                          <td
                            key={d}
                            style={{
                              background: v
                                ? "rgba(117,95,230," +
                                  (0.04 +
                                    (0.44 * (v - low)) / (high - low || 1)) +
                                  ")"
                                : "",
                            }}
                          >
                            {fmt(v)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      ) : (
        empty(tr("No valid price pairs for IV calculation."))
      )}
      <p>
        {tr("European model · rate")} {rate}
        {tr("% · dividends")} {div}
        {tr("% · underlying price")} {fmt(m.spot)}
        {tr(
          ". The close and snapshot times may differ. HV uses 20 daily log returns.",
        )}{" "}
      </p>
    </div>
  );
}
