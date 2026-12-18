import { useState } from "react";
import { set, useDesk, useAPI, fmt } from "./core";
import { labelFrame, fast, ranges, units, hint, frameTime } from "./frames";
import type { Bar } from "./market";
export const groups: Record<string, string[]> = {
  Сделки: ["1t", "10t", "50t", "100t", "500t", "1000t"],
  Секунды: ["1s", "5s", "10s", "15s", "30s"],
  Минуты: ["1m", "2m", "3m", "5m", "10m", "15m", "20m", "30m", "45m"],
  Часы: ["1h", "2h", "3h", "4h", "6h", "8h", "12h"],
  Календарь: ["1d", "2d", "3d", "1w", "2w", "1M", "3M", "6M", "1y"],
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
          Интервал
          <select
            aria-label="Интервал"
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
                    {f === "1t" ? " · сделки" : ""}
                  </option>
                ))}
              </optgroup>
            ))}
            <option value="custom">Свой интервал…</option>
          </select>
        </label>
        {custom ? (
          <>
            <label>
              Количество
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
              Единица
              <select
                aria-label="Единица"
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
            Для новых интервалов запустите сервер 0.4.0 из комплекта v1.4. На
            этом сервере доступны прежние интервалы.
          </strong>
        ) : (
          <span>{hint(frame, src)}</span>
        )}
        {src === "schwab" && (
          <span>
            История тиков и секунд доступна через Alpaca IEX и демо сервера.
          </span>
        )}
        {source === "sim" && (
          <span>При загрузке будет выбран источник «Демо сервера».</span>
        )}
        {fast(frame) && span > 5 && (
          <strong>
            Выбрано дней — {span}. Загрузка всех сделок за такой период может
            занять много времени.{" "}
            <button type="button" onClick={() => set({ start: end })}>
              Только последний день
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
        <strong>Лента сделок · UTC</strong>
        <div className="bar">
          <button disabled={!p} onClick={() => go(p - 1)}>
            Новее
          </button>
          <span>
            {p + 1} / {last + 1}
          </span>
          <button disabled={p === last} onClick={() => go(p + 1)}>
            Ранее
          </button>
        </div>
      </div>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {[
                "Дата",
                "Время",
                "Цена",
                "Объём",
                "Биржа",
                "ID сделки",
                "Условия",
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
