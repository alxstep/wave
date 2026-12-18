import { tr } from "./i18n.ts";
import { unsupportedVix, vixNotice } from "./availability";
import { windowParams, batch } from "./frames";
import { bs, days as remaining } from "./finance";
import { useMemo } from "react";
import { day, useAPI, useDesk, demoPrices, trainingSymbol } from "./core";
export type Bar = {
  event_at: string;
  open: number;
  close: number;
  high: number;
  low: number;
  volume: number;
  exchange?: string;
  trade_id?: string;
  conditions?: string;
};
export type Contract = {
  contract: string;
  expiration: string;
  strike: number;
  right: "C" | "P";
  bid: number | null;
  ask: number | null;
  multiplier: number;
  received_at: string;
  quality: string;
  adjusted?: boolean;
  event_at: string | null;
};
export const names: Record<string, string> = {
  SPY: "SPDR S&P 500 ETF",
  QQQ: "Invesco QQQ",
  AAPL: "Apple",
  NVDA: "NVIDIA",
  MSFT: "Microsoft",
  TSLA: "Tesla",
  AMD: "AMD",
};
export function sample(symbol: string) {
  let seed = [...symbol].reduce((n, x) => n * 31 + x.charCodeAt(0), 9) >>> 0;
  const rand = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  if (!trainingSymbol(symbol)) return [];
  let p = demoPrices[symbol];
  const bars: Bar[] = [];
  for (let i = -530; i < 0; i++) {
    const t = day(i);
    if ([0, 6].includes(new Date(t).getUTCDay())) continue;
    const open = p * (0.996 + rand() * 0.008);
    p = open * (0.984 + rand() * 0.034);
    bars.push({
      event_at: t + "T05:00:00Z",
      open,
      close: p,
      high: Math.max(open, p) * (1 + rand() * 0.009),
      low: Math.min(open, p) * (1 - rand() * 0.009),
      volume: Math.round((rand() + 0.25) * 5e7),
    });
  }
  return bars;
}
export function trainingBars(
  symbol: string,
  start: string,
  end: string,
  frame: string,
) {
  const bars = sample(symbol).filter(
    (b) => b.event_at.slice(0, 10) >= start && b.event_at.slice(0, 10) <= end,
  );
  if (frame === "1d") return bars;
  const unit = frame.at(-1),
    n = +frame.slice(0, -1),
    out: Bar[] = [];
  let last: number | undefined;
  for (const b of bars) {
    const t = new Date(b.event_at),
      day = Math.floor(+t / 86400000);
    const key =
      unit === "M"
        ? Math.floor((t.getUTCFullYear() * 12 + t.getUTCMonth()) / n)
        : unit === "y"
          ? Math.floor(t.getUTCFullYear() / n)
          : unit === "w"
            ? Math.floor((day - 4) / (7 * n))
            : Math.floor(day / n);
    if (key !== last) {
      out.push({ ...b });
      last = key;
    } else {
      const a = out.at(-1)!;
      a.high = Math.max(a.high, b.high);
      a.low = Math.min(a.low, b.low);
      a.close = b.close;
      a.volume += b.volume;
    }
  }
  return out;
}
export function synthetic(symbol: string, s: number): Contract[] {
  const step = s > 300 ? 5 : s > 120 ? 2.5 : 1,
    mid = Math.round(s / step) * step,
    now = new Date().toISOString(),
    rows: Contract[] = [];
  for (const days of [14, 35, 63, 98]) {
    for (let i = -12; i <= 12; i++) {
      let k = mid + i * step,
        exp = day(days),
        t = remaining(exp) / 365;
      const vol = 0.195 + 0.022 * (i / 12) ** 2 - (0.025 * i) / 12 + 0.035 * t;
      for (const right of ["C", "P"] as const) {
        const fair = bs(s, k, t, vol, 0.04, 0, right).price;
        const bid = Math.max(0.01, +(fair * 0.995 - 0.035).toFixed(2)),
          ask = +Math.max(bid + 0.02, fair * 1.005 + 0.035).toFixed(2);
        rows.push({
          strike: k,
          expiration: exp,
          right,
          contract: symbol + exp + right + k,
          bid,
          ask,
          multiplier: 100,
          received_at: now,
          event_at: now,
          quality: "ok",
        });
      }
    }
  }
  return rows;
}
export function useMarket(count = batch) {
  const { source, symbol, start, end, frame } = useDesk(),
    sim = source === "sim";
  const b = useAPI(
    "/v1/bars?" +
      new URLSearchParams({
        symbol,
        source,
        start,
        end,
        frame,
        ...windowParams(count + 1),
      }),
    0,
    !sim,
  );
  const c = useAPI(
    "/v1/chain?" + new URLSearchParams({ symbol, source }),
    0,
    !sim && source !== "alpaca",
  );
  const bars: Bar[] = useMemo(
    () =>
      sim
        ? trainingBars(symbol, start, end, frame)
        : (b.data?.rows || []).slice(-count),
    [sim, symbol, start, end, frame, count, b.data?.rows],
  );
  const latest = bars.at(-1),
    spot = latest?.close || 0;
  const chain: Contract[] = useMemo(
    () => (sim ? (spot ? synthetic(symbol, spot) : []) : c.data?.rows || []),
    [symbol, spot, sim, c.data],
  );
  const dates = useMemo(
    () => Array.from(new Set(chain.map((x) => x.expiration))).sort(),
    [chain],
  );
  const error =
    (sim || source === "demo") && !trainingSymbol(symbol)
      ? symbol +
        tr(" is not in the simulator. Select a provider for live quotes.")
      : unsupportedVix(source, symbol)
        ? vixNotice
        : !sim && (b.error || c.error)?.message;
  return {
    symbol,
    source,
    snapshot: b.data?.snapshot,
    more: !sim && !!b.data?.snapshot && b.data.rows.length > count,
    spot,
    bars,
    chain,
    dates,
    latest,
    sim,
    frame,
    loading: !sim && b.isLoading,
    error,
  };
}
export type Market = ReturnType<typeof useMarket>;
export const move = (a: Bar[]) =>
  a.length > 1 ? (a.at(-1)!.close / a.at(-2)!.close - 1) * 100 : 0;
export function sma(a: number[], n: number) {
  let s = 0;
  return a.map((x, i) => {
    s += x - (i >= n ? a[i - n] : 0);
    return s / Math.min(i + 1, n);
  });
}
