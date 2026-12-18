import { tr } from "./i18n.ts";
import { download } from "./export";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useState } from "react";
import { useMarket, type Market } from "./market";
import { type Leg, summary, payoff, days, bs } from "./finance";
import { equity, validate, liquidation, type Position } from "./ledger";
import {
  Panel,
  Num,
  Metric,
  empty,
  fmt,
  tone,
  notify,
  date,
  useDesk,
  set,
} from "./core";
import { Plot } from "./plot";
export const account = create<{ all: Position[]; halted: boolean }>()(
  persist(() => ({ all: [] as Position[], halted: false as boolean }), {
    name: "volna.practice.v1",
  }),
);
export function Ticket({ m, legs }: { m: Market; legs: Leg[] }) {
  const { fee, limit, capital } = useDesk(),
    { all, halted } = account(),
    stats = summary(legs, fee),
    available = equity(
      all.filter((p) => p.source === m.source),
      capital,
    );
  const error =
    !m.sim &&
    m.source !== "demo" &&
    legs.some(
      ({ c }) => !c.event_at || Date.now() - Date.parse(c.event_at) > 300000,
    )
      ? tr("Snapshot is over five minutes old")
      : validate(legs, fee, available.free, limit, halted);
  function submit() {
    if (error) return;
    if (
      !confirm(
        tr("Paper trade ") +
          m.symbol +
          " · " +
          legs
            .map((l) => l.n + " × " + l.c.right + " " + l.c.strike)
            .join(", ") +
          tr(" · risk ") +
          fmt(stats.loss) +
          tr(" USD. Open position?"),
      )
    )
      return;
    const id = crypto.randomUUID(),
      position = {
        id,
        symbol: m.symbol,
        source: m.source,
        legs,
        opened: new Date().toISOString(),
        fee,
        risk: stats.loss,
        cost: stats.cost,
      };
    account.setState({ all: [position, ...all] });
    location.hash = "paper";
  }
  return (
    <Panel
      title={tr("Paper trading")}
      tools={
        <button disabled={!!error} onClick={submit} className="primary">
          {tr("Open paper position")}{" "}
        </button>
      }
    >
      <p>
        {error && <b className="loss">{error} · </b>}
        {tr("Available")} {fmt(available.free)} {tr("$ · limit")} {fmt(limit)}{" "}
        {tr("$ · Saved prices only. No order will be sent to a broker.")}{" "}
      </p>
    </Panel>
  );
}
// Keep valuing simulator contracts even when they roll out of the displayed strikes.
function quotes(p: Position, m: Market) {
  if (!m.sim || !m.spot) return m.chain;
  return p.legs.map(({ c }) => {
    const same = m.chain.find((x) => x.contract === c.contract);
    if (same) return same;
    const t = days(c.expiration) / 365;
    const step = m.spot > 300 ? 5 : m.spot > 120 ? 2.5 : 1;
    const distance = (c.strike / step - Math.round(m.spot / step)) / 12;
    const vol = Math.min(
      1,
      0.195 + 0.022 * distance ** 2 - 0.025 * distance + 0.035 * t,
    );
    const price = bs(m.spot, c.strike, t, vol, 0.04, 0, c.right).price;
    const bid = Math.max(0.01, +(price * 0.995 - 0.035).toFixed(2));
    return {
      ...c,
      bid,
      ask: +Math.max(bid + 0.02, price * 1.005 + 0.035).toFixed(2),
    };
  });
}
export function Portfolio() {
  const m = useMarket(),
    { all, halted } = account(),
    { capital, limit } = useDesk(),
    [settle, update] = useState(0);
  const list = all.filter((p) => p.source === m.source),
    open = list.filter((p) => !p.closed),
    local = open.filter((p) => p.symbol === m.symbol),
    { free, pnl, reserved } = equity(list, capital);
  const close = (p: Position, mark: { result: number; exit: number }) => {
    if (confirm(tr("Realize paper P&L of ") + fmt(mark.result) + " USD?"))
      account.setState({
        all: all.map((j) =>
          j.id === p.id
            ? { ...p, ...mark, closed: new Date().toISOString() }
            : j,
        ),
      });
  };
  const xx = Array.from({ length: 81 }, (_, i) => m.spot * (0.6 + i / 100));
  const exp = local[0]?.legs[0].c.expiration,
    same = local.filter((p) => p.legs[0].c.expiration === exp);
  return (
    <div className="stack">
      <Panel
        title={tr("Paper account · USD")}
        tools={
          <>
            <button
              disabled={!list.length}
              onClick={() =>
                download(
                  "paper-" + m.source,
                  list.map(({ legs, ...p }) => ({
                    ...p,
                    legs: legs
                      .map((l) => l.c.contract + " x " + l.n)
                      .join(" / "),
                  })),
                )
              }
            >
              {tr("Export log to CSV")}{" "}
            </button>
            <button
              className={halted ? "primary" : "danger"}
              onClick={() => account.setState({ halted: !halted })}
            >
              {halted ? tr("Enable entries") : tr("Pause entries")}
            </button>
          </>
        }
      >
        <div className="metrics">
          <Metric label={tr("Balance")} value={fmt(capital + pnl)} />
          <Metric label={tr("Realized P&L")} value={fmt(pnl)} cls={tone(pnl)} />
          <Metric label={tr("Risk reserve")} value={fmt(reserved)} />
          <Metric
            label={tr("Free capital")}
            value={fmt(free)}
            cls={free < 0 ? "loss" : ""}
          />
          <Metric label={tr("Open")} value={open.length} />
        </div>
        <div className="form padded">
          <Num
            label={tr("Starting capital, $")}
            value={capital}
            min={1}
            update={(capital) => set({ capital })}
          />
          <Num
            label={tr("Position limit, $")}
            value={limit}
            min={1}
            update={(limit) => set({ limit })}
          />
          <a className="btn primary" href="#strategy">
            {tr("Build position")}{" "}
          </a>
        </div>
      </Panel>
      <Panel
        title={tr("Positions and trade log")}
        tools={<small>{tr("Separate balance for each source")}</small>}
      >
        {list.length ? (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  {[
                    tr("Symbol"),
                    tr("Opened"),
                    tr("Expiration"),
                    tr("Contracts"),
                    tr("Debit, $"),
                    tr("Risk, $"),
                    "P&L $",
                    tr("Status"),
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.map((p) => {
                  const active = p.symbol === m.symbol,
                    expired = !days(p.legs[0].c.expiration);
                  const mark =
                    active && !p.closed
                      ? expired && settle > 0
                        ? {
                            exit: payoff(p.legs, settle, p.fee) + p.cost,
                            result: payoff(p.legs, settle, p.fee),
                          }
                        : liquidation(p, quotes(p, m))
                      : null;
                  const value = p.result ?? mark?.result;
                  return (
                    <tr key={p.id}>
                      <td>
                        <button
                          onClick={() => {
                            set({ symbol: p.symbol });
                            update(0);
                          }}
                        >
                          {p.symbol}
                        </button>
                      </td>
                      <td>{date(p.opened)}</td>
                      <td>{date(p.legs[0].c.expiration)}</td>
                      <td>
                        {p.legs
                          .map((l) => l.n + "×" + l.c.right + l.c.strike)
                          .join(" / ")}
                      </td>
                      <td>{fmt(p.cost)}</td>
                      <td>{fmt(p.risk)}</td>
                      <td className={tone(value || 0)}>{fmt(value)}</td>
                      <td>
                        {p.closed ? (
                          tr("Closed position")
                        ) : !active ? (
                          tr("Select a symbol")
                        ) : mark ? (
                          <button onClick={() => close(p, mark)}>
                            {expired ? tr("Calculate") : tr("Close position")}
                          </button>
                        ) : expired ? (
                          tr("Price required")
                        ) : (
                          tr("No quote")
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          empty(tr("Start with the strategy builder."))
        )}
      </Panel>
      {local.some((p) => !days(p.legs[0].c.expiration)) && (
        <div className="padded">
          <Num
            label={tr("Enter the settlement price for the expired contract")}
            value={settle}
            min={0}
            step={0.01}
            update={update}
          />
        </div>
      )}
      {same.length > 0 && m.spot > 0 && (
        <Panel title={m.symbol + tr(" · P&L at ") + date(exp)}>
          <Plot
            x={xx}
            marker={m.spot}
            sets={[
              {
                title: tr("Positions on this date"),
                values: xx.map((x) =>
                  same.reduce((a, p) => a + payoff(p.legs, x, p.fee), 0),
                ),
                color: "var(--accent)",
              },
            ]}
          />
        </Panel>
      )}
      <p>
        {tr(
          "Positions are stored in this browser. Use one tab for the account. The simulator reserves the sum of maximum losses at expiration. It does not calculate broker margin. P&L for the selected symbol uses the opposite side of the latest spread and includes exit fees. After expiration, enter the settlement price for each date.",
        )}{" "}
      </p>
    </div>
  );
}
