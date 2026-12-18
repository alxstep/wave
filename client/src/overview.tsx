import { tr } from "./i18n.ts";
import { FrameSelect } from "./chartControls";
import { intraday, fast, windowParams } from "./frames";
import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import {
  useDesk,
  Panel,
  Metric,
  api,
  ticker,
  fmt,
  signed,
  tone,
  empty,
  date,
  useAPI,
  set,
} from "./core";
import { trainingBars, move, type Bar, names } from "./market";
import { Spark } from "./marketUI";
import { Plot } from "./plot";
import { download } from "./export";
export function QuickLoad() {
  const jobs = useAPI("/v1/jobs", 15000),
    d = useDesk();
  const matches = (jobs.data || []).filter(
    (j: any) =>
      j.request.kind === "bars" && j.state === "done" && j.fetched > 0,
  );
  const last =
    matches.find(
      (j: any) =>
        j.request.symbol === d.symbol &&
        (d.source === "sim" || j.request.source === d.source),
    ) ?? matches[0];
  if (!last) return null;
  const r = last.request;
  return (
    <button
      className="quick"
      title={r.start + " — " + r.end}
      onClick={() => {
        set({ source: r.source, start: r.start, end: r.end, frame: r.frame });
        ticker(r.symbol);
        location.hash = "market";
      }}
    >
      {tr("From server ·")} {r.symbol} / {r.source}
    </button>
  );
}
export function Overview() {
  const { watch, source, start, end, frame } = useDesk();
  const tickers = watch.slice(0, 12);
  const quotes = useQueries({
    queries: tickers.map((symbol) => {
      const path =
        "/v1/bars?" +
        new URLSearchParams({
          symbol,
          source,
          start,
          end,
          frame,
          ...windowParams(250),
        });
      return {
        queryKey: [path],
        queryFn: () => api(path),
        enabled: source !== "sim",
      };
    }),
  });
  const fixtures = useMemo(
    () =>
      source === "sim"
        ? watch.slice(0, 12).map((s) => trainingBars(s, start, end, frame))
        : [],
    [watch, source, start, end, frame],
  );
  const instruments = tickers
    .map((symbol, i) => {
      const bars: Bar[] =
        source === "sim" ? fixtures[i].slice(-250) : quotes[i].data?.rows || [];
      const last = bars.at(-1),
        change = move(bars);
      return {
        symbol,
        bars,
        last,
        change,
        total: last ? 100 * (last.close / bars[0].close - 1) : NaN,
      };
    })
    .filter((r) => r.last && r.bars.length > 1)
    .sort((a, b) => b.change - a.change);
  const top = instruments.slice(0, 5),
    common = top.map((r) => new Map(r.bars.map((b) => [b.event_at, b.close])));
  const dates = (top[0]?.bars || [])
    .map((x) => x.event_at)
    .filter((t) => common.every((m) => m.has(t)))
    .slice(-250);
  const up = instruments.filter((x) => x.change > 0).length,
    down = instruments.filter((x) => x.change < 0).length;
  return (
    <div className="stack">
      <div className="bar">
        <FrameSelect />
      </div>
      <Panel
        title={tr("Watchlist overview")}
        tools={
          <button
            disabled={!instruments.length}
            onClick={() =>
              download(
                "watch-" + source,
                instruments.map((r) => ({
                  source,
                  symbol: r.symbol,
                  asof: r.last?.event_at,
                  price: r.last?.close,
                  change: r.change,
                  total: r.total,
                })),
              )
            }
          >
            {tr("Export CSV")}{" "}
          </button>
        }
      >
        <div className="metrics">
          <Metric
            label={tr("With data")}
            value={instruments.length + " / " + tickers.length}
          />
          <Metric label={tr("Gainers")} value={up} cls="gain" />
          <Metric label={tr("Decliners")} value={down} cls="loss" />
          <Metric
            label={tr("Unchanged")}
            value={instruments.length - up - down}
          />
        </div>
        <div className="heat">
          {instruments.map((r) => (
            <button
              key={r.symbol}
              style={{
                backgroundColor:
                  "color-mix(in srgb, var(--" +
                  (r.change >= 0 ? "up" : "down") +
                  ") " +
                  Math.min(35, 6 + 9 * Math.abs(r.change)) +
                  "%, var(--paper))",
              }}
              onClick={() => {
                ticker(r.symbol);
                location.hash = "market";
              }}
            >
              <strong>{r.symbol}</strong>
              <span className={tone(r.change)}>{signed(r.change)}%</span>
              <small>{fmt(r.last?.close)} USD</small>
            </button>
          ))}
        </div>
        <p>
          {tr(
            "Up to 12 symbols and the latest 250 records per symbol in this period. Changes are relative to the previous bar. Select a symbol to open its chart.",
          )}{" "}
        </p>
      </Panel>
      {dates.length > 1 && (
        <Panel title={tr("Return comparison · %")}>
          <Plot
            series="market"
            x={dates.map((_, i) => i)}
            labels={dates.map((t) =>
              intraday(frame)
                ? t.slice(5, fast(frame) ? 19 : 16).replace("T", " ")
                : date(t),
            )}
            sets={top.map((r, j) => ({
              title: r.symbol,
              color: [
                "var(--accent)",
                "var(--up)",
                "var(--down)",
                "#e69a25",
                "#469bcc",
              ][j],
              values: dates.map(
                (t) => 100 * (common[j].get(t)! / common[j].get(dates[0])! - 1),
              ),
            }))}
          />
          <p>
            {tr(
              "Top five by single-bar return. Returns start at the first close among the last 250 shared timestamps.",
            )}{" "}
          </p>
        </Panel>
      )}
      <Panel title={tr("Instruments")}>
        {instruments.length ? (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>{tr("Symbol")}</th>
                  <th>{tr("Last bar UTC")}</th>
                  <th>{tr("Close")}</th>
                  <th>{tr("Trend")}</th>
                  <th>{tr("Window return")}</th>
                  <th>{tr("Volume")}</th>
                </tr>
              </thead>
              <tbody>
                {instruments.map((r) => (
                  <tr key={r.symbol}>
                    <td>
                      {r.symbol}　<small>{names[r.symbol]}</small>
                    </td>
                    <td>{r.last!.event_at.slice(0, 16).replace("T", " ")}</td>
                    <td>{fmt(r.last!.close)}</td>
                    <td className={tone(r.total)}>
                      <Spark values={r.bars.slice(-40).map((b) => b.close)} />
                    </td>
                    <td className={tone(r.total)}>{signed(r.total)}%</td>
                    <td>{fmt(r.last!.volume, 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          empty(tr("Add symbols in Market and load their bars."))
        )}
      </Panel>
    </div>
  );
}
