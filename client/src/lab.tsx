import { tr } from "./i18n.ts";
import { FrameSelect } from "./chartControls";
import { intraday, fast } from "./frames";
import { download } from "./export";
import { useEffect, useMemo, useState } from "react";
import { Panel, Metric, fmt, tone, Num, date, useDesk, empty } from "./core";
import { useMarket, type Bar } from "./market";
import { Plot } from "./plot";
import { Chart } from "./marketUI";
import { rules, calls, backtest } from "./research";
export function Lab() {
  const m = useMarket(10000);
  return m.bars.length >= 5 ? (
    <>
      {m.more && (
        <p>
          {tr("Results use the last 10,000 records in the selected period.")}
        </p>
      )}
      <Study
        key={m.symbol + m.source + m.frame + m.bars.length}
        bars={m.bars}
      />
    </>
  ) : (
    <>
      <FrameSelect />
      {empty(tr("Load at least five bars for the selected dates."))}
    </>
  );
}
export function Report({
  bars,
  result,
  capital,
  minute = false,
}: {
  bars: Bar[];
  result: ReturnType<typeof backtest>;
  capital: number;
  minute?: boolean;
}) {
  const context = useDesk();
  const indexes = bars
    .map((_, i) => i)
    .filter(
      (i) => i % Math.ceil(bars.length / 900) === 0 || i === bars.length - 1,
    );
  const when = (t: string) =>
    intraday(context.frame)
      ? t.slice(5, fast(context.frame) ? 19 : 16).replace("T", " ")
      : date(t);
  return (
    <>
      <Panel
        title={tr("Equity curve")}
        tools={
          <button
            onClick={() => {
              const tx = new Map(result.orders.map((o) => [o.i, o]));
              download(
                "wave-" + context.source + "-" + context.symbol,
                bars.map((b, i) => ({
                  symbol: context.symbol,
                  source: context.source,
                  time: b.event_at,
                  close: b.close,
                  equity: result.curve[i],
                  side: tx.get(i)?.side,
                  price: tx.get(i)?.price,
                  qty: tx.get(i)?.qty,
                })),
              );
            }}
          >
            {tr("Export results to CSV")}{" "}
          </button>
        }
      >
        <div className="metrics">
          <Metric
            label={tr("P&L, $")}
            value={fmt(result.net)}
            cls={tone(result.net)}
          />
          <Metric label={tr("Max drawdown")} value={fmt(result.dd) + "%"} />
          <Metric label={tr("Closed")} value={result.count} />
          <Metric label={tr("Win rate, %")} value={fmt(result.win)} />
          <Metric
            label={tr("Sharpe · zero risk-free rate")}
            value={minute ? "—" : fmt(result.sharpe)}
          />
          <Metric label={tr("Open units")} value={fmt(result.qty)} />
        </div>
        <Plot
          series="market"
          x={indexes}
          labels={indexes.map((i) => when(bars[i].event_at))}
          zero={false}
          sets={[
            {
              title: tr("Strategy"),
              color: "var(--accent)",
              values: indexes.map((i) => result.curve[i]),
            },
            {
              title: tr("Buy and hold before costs"),
              color: "var(--up)",
              values: indexes.map(
                (i) => (capital * bars[i].close) / bars[0].close,
              ),
            },
          ]}
        />
      </Panel>
      <Panel
        title={tr("Execution log")}
        tools={<small>{tr("Last 300 events")}</small>}
      >
        {result.orders.length ? (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>{tr("Date UTC")}</th>
                  <th>{tr("Event")}</th>
                  <th>{tr("Price, $")}</th>
                  <th>{tr("Units")}</th>
                  <th>{tr("Marked-to-market equity")}</th>
                </tr>
              </thead>
              <tbody>
                {result.orders
                  .slice(-300)
                  .reverse()
                  .map((o) => (
                    <tr key={o.i}>
                      <td>{when(bars[o.i].event_at)}</td>
                      <td>{o.side}</td>
                      <td>{fmt(o.price)}</td>
                      <td>{fmt(o.qty, 4)}</td>
                      <td>{fmt(result.curve[o.i])}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        ) : (
          empty(tr("No fills. Check the series length and signal conditions."))
        )}
      </Panel>
    </>
  );
}
function Study({ bars }: { bars: Bar[] }) {
  const { symbol, capital, fee, rate, div, frame } = useDesk();
  const [fast, f] = useState(10),
    [slow, s] = useState(30),
    [cost, c] = useState(5),
    [pos, seek] = useState(bars.length),
    [playing, play] = useState(false),
    [kind, choose] = useState("trend"),
    [vol, v] = useState(24);
  useEffect(() => {
    if (!playing) return;
    if (pos === bars.length) {
      play(false);
      return;
    }
    let t = setTimeout(() => seek(pos + 1), 300);
    return () => clearTimeout(t);
  }, [pos, playing]);
  const visible = useMemo(() => bars.slice(0, pos), [bars, pos]),
    xs = visible.map((b) => b.close);
  const signals = rules(xs, fast, slow, kind === "revert");
  const result =
    kind === "call"
      ? calls(visible, signals, capital, cost, vol, rate, div, fee)
      : backtest(visible, signals, capital, cost);
  return (
    <div className="stack">
      <Panel title={symbol + tr(" · Backtest")}>
        <div className="form padded">
          <label>
            {tr("Model")}{" "}
            <select value={kind} onChange={(e) => choose(e.target.value)}>
              <option value="trend">{tr("SMA · Trend following")}</option>
              <option value="revert">{tr("SMA · Mean reversion")}</option>
              {frame === "1d" && (
                <option value="call">{tr("30-day call model")}</option>
              )}
            </select>
          </label>
          <Num
            label={tr("Fast SMA")}
            min={1}
            max={250}
            update={f}
            value={fast}
          />
          <Num
            label={tr("Slow SMA")}
            min={2}
            max={500}
            update={s}
            value={slow}
          />
          <Num
            label={tr("Costs, bps")}
            min={0}
            max={1000}
            value={cost}
            update={c}
          />
          {kind === "call" && (
            <Num
              label={tr("Fixed IV, %")}
              min={1}
              max={250}
              value={vol}
              update={v}
            />
          )}
        </div>
        <p>
          {kind === "call"
            ? tr(
                "Hypothetical ATM call for 100 units at a modeled premium. Valued at the first bar close at least 30 calendar days later. Historical option quotes are not used.",
              )
            : tr(
                "Long or cash. Invest all capital using fractional units. Exit on the opposite signal. Costs apply on each side. Unrealized P&L uses the last close.",
              )}{" "}
          {tr(
            "Signals use the closing price and entries use the next open. Data may include later revisions.",
          )}{" "}
        </p>
      </Panel>
      <Panel
        title={tr("Replay · ") + date(visible.at(-1)!.event_at)}
        tools={
          <>
            <button
              onClick={() => {
                play(false);
                seek(2);
              }}
            >
              {tr("Restart")}{" "}
            </button>
            <button
              onClick={() => {
                if (pos === bars.length) seek(2);
                play(!playing);
              }}
            >
              {playing ? tr("Pause") : tr("Play")}
            </button>
            <button
              onClick={() => {
                play(false);
                seek(Math.min(pos + 1, bars.length));
              }}
            >
              {tr("Step")}{" "}
            </button>
            <button
              onClick={() => {
                play(false);
                seek(bars.length);
              }}
            >
              {tr("Go to end")}{" "}
            </button>
          </>
        }
      >
        <div className="padded bar">
          <input
            style={{ flex: 1 }}
            aria-label={tr("Bar")}
            type="range"
            min={2}
            max={bars.length}
            value={pos}
            onChange={(e) => {
              play(false);
              seek(+e.target.value);
            }}
          />
          <span>
            {pos} / {bars.length}
          </span>
        </div>
        <Chart bars={visible} />
      </Panel>
      {fast >= slow ? (
        empty(tr("The fast SMA period must be shorter than the slow one."))
      ) : (
        <Report
          bars={visible}
          result={result}
          minute={frame !== "1d"}
          capital={capital}
        />
      )}
    </div>
  );
}
