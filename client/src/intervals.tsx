import { tr } from "./i18n.ts";
import { useState } from "react";
import { set, useDesk, useAPI, fmt } from "./core";
import { labelFrame, fast, ranges, units, hint, frameTime } from "./frames";
import type { Bar } from "./market";
export const groups: Record<string, string[]> = {
  [tr("Trades")]: ["1t", "10t", "50t", "100t", "500t", "1000t"],
  [tr("Seconds")]: ["1s", "5s", "10s", "15s", "30s"],
  [tr("Minutes")]: ["1m", "2m", "3m", "5m", "10m", "15m", "20m", "30m", "45m"],
  [tr("Hours")]: ["1h", "2h", "3h", "4h", "6h", "8h", "12h"],
  [tr("Calendar")]: ["1d", "2d", "3d", "1w", "2w", "1M", "3M", "6M", "1y"],
};
const choices = Object.values(groups).flat();
export function IntervalPicker({ src }: { src: string }) {
  const { frame, start, end, source } = useDesk(),
    providers = useAPI("/v1/providers", 10000);
  const [editing, edit] = useState(!choices.includes(frame));
  const legacy = !!providers.data && !providers.data[src]?.intervals;
  const can = (f: string) => src !== "schwab" || !fast(f);
  const change = (f: string, custom = false) => {
    edit(custom);
    set({ source: src, frame: f });
  };
  const unit = frame.slice(-1);
  const span = 1 + (Date.parse(end) - Date.parse(start)) / 86400000;
  const custom = editing || !choices.includes(frame);
  return (
    <div className="intervals wide">
      <div className="interval-row">
        <label>
          {tr("Interval")}{" "}
          <select
            aria-label={tr("Interval")}
            value={custom ? "custom" : frame}
            onChange={(e) =>
              e.target.value === "custom"
                ? change("7m", true)
                : change(e.target.value)
            }
          >
            {Object.entries(groups).map(([name, items]) => (
              <optgroup key={name} label={name}>
                {items.map((f) => (
                  <option key={f} disabled={!can(f)} value={f}>
                    {labelFrame(f)}
                    {f === "1t" ? tr(" · trades") : ""}
                  </option>
                ))}
              </optgroup>
            ))}
            <option value="custom">{tr("Custom interval…")}</option>
          </select>
        </label>
        {custom ? (
          <>
            <label>
              {tr("Count")}{" "}
              <input
                type="number"
                required
                min={1}
                max={ranges[unit]}
                step={1}
                key={unit}
                defaultValue={frame.slice(0, -1)}
                onChange={(e) => {
                  if (e.target.validity.valid)
                    change(String(e.target.valueAsNumber) + unit, true);
                }}
              />
            </label>
            <label>
              {tr("Unit")}{" "}
              <select
                aria-label={tr("Unit")}
                value={unit}
                onChange={(e) =>
                  change(
                    Math.min(+frame.slice(0, -1), ranges[e.target.value]) +
                      e.target.value,
                    true,
                  )
                }
              >
                {Object.entries(units).map(([u, label]) => (
                  <option key={u} disabled={!can("1" + u)} value={u}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : null}
      </div>
      <div className="frame-info">
        {legacy ? (
          <strong className="loss">
            {tr(
              "Start the server included with Wave for additional intervals. This server supports only the original intervals.",
            )}{" "}
          </strong>
        ) : (
          <span>{hint(frame, src)}</span>
        )}
        {src === "schwab" && (
          <span>
            {tr(
              "Tick and second history is available from Alpaca IEX and Server demo.",
            )}{" "}
          </span>
        )}
        {source === "sim" && (
          <span>{tr("Loading will switch the source to Server demo.")}</span>
        )}
        {fast(frame) && span > 5 && (
          <strong>
            {tr("Days selected —")} {span}
            {tr(
              ". Loading all trades for this period may take a long time.",
            )}{" "}
            <button type="button" onClick={() => set({ start: end })}>
              {tr("Last day only")}{" "}
            </button>
          </strong>
        )}
      </div>
    </div>
  );
}
export function TradeTape({ bars }: { bars: Bar[] }) {
  const [page, go] = useState(0),
    last = Math.max(0, Math.ceil(bars.length / 25) - 1),
    p = Math.min(page, last);
  const rows = bars
    .slice(Math.max(0, bars.length - (p + 1) * 25), bars.length - p * 25)
    .reverse();
  return (
    <div className="tape">
      <div className="row">
        <strong>{tr("Time and sales · UTC")}</strong>
        <div className="bar">
          <button disabled={!p} onClick={() => go(p - 1)}>
            {tr("Newer")}{" "}
          </button>
          <span>
            {p + 1} / {last + 1}
          </span>
          <button disabled={p === last} onClick={() => go(p + 1)}>
            {tr("Older")}{" "}
          </button>
        </div>
      </div>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {[
                tr("Date"),
                tr("Time"),
                tr("Price"),
                tr("Volume"),
                tr("Exchange"),
                tr("Trade ID"),
                tr("Conditions"),
              ].map((v) => (
                <th key={v}>{v}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((b, i) => (
              <tr key={i}>
                <td>{b.event_at.slice(0, 10)}</td>
                <td>{frameTime(b.event_at, "1t")}</td>
                <td>{b.close}</td>
                <td>{b.volume}</td>
                <td>{b.exchange}</td>
                <td>{b.trade_id}</td>
                <td>{b.conditions || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
