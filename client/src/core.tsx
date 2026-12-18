import { tr, locale, message } from "./i18n.ts";
import type { Indicator } from "./analysis";
import { useEffect, useState, type ReactNode } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { QueryClient, useQuery } from "@tanstack/react-query";
import { GripHorizontal, Maximize2, Minimize2 } from "lucide-react";
export const client = new QueryClient({
  defaultOptions: {
    queries: { retry: false, staleTime: 5000, refetchOnWindowFocus: false },
  },
});
export const fmt = (x?: number | null, n = 2) =>
  x == null || !Number.isFinite(x)
    ? "—"
    : x.toLocaleString(locale, {
        minimumFractionDigits: n,
        maximumFractionDigits: n,
      });
export const signed = (x: number, n = 2) => (x > 0 ? "+" : "") + fmt(x, n);
export const tone = (x: number) => (x > 0 ? "gain" : x < 0 ? "loss" : "");
export const day = (offset = 0) =>
  new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
export const date = (x: string) =>
  new Date(x).toLocaleDateString(locale, {
    day: "numeric",
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  });
export const sources: Record<string, string> = {
  sim: tr("Simulator"),
  demo: tr("Server demo"),
  schwab: "Schwab",
  alpaca: "Alpaca IEX",
};
export const initial = {
  dark: false,
  compact: false,
  workspace: "Main",
  spaces: ["Main", "Analysis"],
  orders: {} as Record<string, string[]>,
  widths: {} as Record<string, number>,
  symbol: "SPY",
  source: "sim",
  watch: ["SPY", "QQQ", "AAPL", "NVDA", "MSFT", "TSLA", "AMD"],
  start: day(-365),
  end: day(),
  frame: "1d",
  indicators: [{ kind: "SMA", n: 20, color: "#8470f4" }] as Indicator[],
  rate: 4,
  div: 0,
  fee: 0.65,
  capital: 25000,
  limit: 1200,
};
export const useDesk = create<typeof initial>()(
  persist(() => initial, { name: "volna.desk.v1" }),
);
export const set = useDesk.setState;
export const demoPrices: Record<string, number> = {
  SPY: 520,
  QQQ: 410,
  AAPL: 206,
  NVDA: 130,
  MSFT: 394,
  TSLA: 252,
  AMD: 126,
  ABBV: 180,
  NFLX: 95,
  AMZN: 215,
  META: 560,
  GOOGL: 178,
};
export const demoList = Object.keys(demoPrices);
export const trainingSymbol = (s: string) => Object.hasOwn(demoPrices, s);
export function ticker(s: string) {
  const symbol = s.trim().toUpperCase();
  if (!/^[A-Z0-9$][A-Z0-9.$_-]{0,23}$/.test(symbol))
    return notify(tr("Check the symbol"));
  const source = useDesk.getState().source;
  if ((source === "demo" || source === "sim") && !trainingSymbol(symbol)) {
    set({ symbol });
    return notify(
      symbol +
        tr(" is not in the simulator. Select a provider for real market data."),
    );
  }
  set((d) => ({
    symbol,
    watch: d.watch.includes(symbol) ? d.watch : [symbol, ...d.watch],
  }));
}
export function notify(message: string) {
  window.dispatchEvent(new CustomEvent("note", { detail: message }));
}
export async function api(
  path: string,
  body?: unknown,
  method = body ? "POST" : "GET",
) {
  const r = await fetch(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(46000),
  });
  const data = await r.json();
  if (!r.ok)
    throw Error(
      Array.isArray(data.detail)
        ? data.detail.map((e: any) => e.msg).join(" · ")
        : message(data.detail) || r.statusText,
    );
  return data;
}
export function useAPI(path: string, interval = 0, enabled = true) {
  return useQuery({
    queryKey: [path],
    queryFn: () => api(path),
    refetchInterval: interval || false,
    enabled,
  });
}
export function useFeed(online: boolean) {
  const [feed, change] = useState(false);
  useEffect(() => {
    if (!online) {
      change(false);
      return;
    }
    let stop = false,
      ws: WebSocket,
      t: number,
      delay = 1000,
      seq = 0,
      refresh = 0;
    function connect() {
      ws = new WebSocket(
        "ws://" + location.host + "/v1/events/ws?after=" + seq,
      );
      ws.onopen = () => {
        change(true);
        delay = 1000;
      };
      ws.onmessage = (e) => {
        seq = JSON.parse(e.data).seq;
        if (!refresh)
          refresh = window.setTimeout(() => {
            client.invalidateQueries();
            refresh = 0;
          }, 450);
      };
      ws.onclose = () => {
        change(false);
        if (!stop) {
          t = window.setTimeout(connect, delay);
          delay = Math.min(15000, delay * 2);
        }
      };
    }
    connect();
    return () => {
      stop = true;
      clearTimeout(t);
      clearTimeout(refresh);
      ws.close();
    };
  }, [online]);
  return feed;
}
export function Panel({
  title,
  tools,
  children,
  cls = "",
}: {
  title: ReactNode;
  tools?: ReactNode;
  children: ReactNode;
  cls?: string;
}) {
  const [big, toggle] = useState(false);
  return (
    <section className={"panel " + cls + (big ? " big" : "")}>
      <div className="ph">
        <strong>{title}</strong>
        <div className="tools">
          {tools}
          <button
            className="icon expand"
            title={big ? tr("Collapse") : tr("Expand")}
            onClick={() => toggle(!big)}
          >
            {big ? <Minimize2 /> : <Maximize2 />}
          </button>
        </div>
      </div>
      {children}
    </section>
  );
}
export function Grid({
  id,
  cards,
}: {
  id: string;
  cards: Record<string, ReactNode>;
}) {
  const { workspace, orders, widths } = useDesk(),
    key = workspace + id;
  const names = Object.keys(cards),
    order = Array.from(
      new Set([
        ...(orders[key] || []).filter((x) => names.includes(x)),
        ...names,
      ]),
    );
  const width = widths[key] ?? 70;
  return (
    <div
      className="grid"
      style={{
        gridTemplateColumns:
          "minmax(0," + width + "fr) minmax(260px," + (100 - width) + "fr)",
      }}
    >
      {order.map((item, i) => (
        <div
          key={item}
          className={i === order.length - 1 && i % 2 === 0 ? "wide" : "cell"}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            let j = order.indexOf(e.dataTransfer.getData("text/plain"));
            if (j < 0) return;
            [order[i], order[j]] = [order[j], order[i]];
            set({ orders: { ...orders, [key]: order } });
          }}
        >
          <span
            draggable
            className="grip"
            title={tr("Drag panel")}
            onDragStart={(e) => e.dataTransfer.setData("text/plain", item)}
          >
            <GripHorizontal size={15} />
          </span>
          {cards[item]}
        </div>
      ))}
      {order.length > 1 && (
        <div
          className="resize"
          style={{ left: width + "%" }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
            const b = e.currentTarget.parentElement!.getBoundingClientRect();
            set({
              widths: {
                ...widths,
                [key]: Math.min(
                  77,
                  Math.max(32, ((e.clientX - b.x) * 100) / b.width),
                ),
              },
            });
          }}
        />
      )}
    </div>
  );
}
export function Metric({
  label,
  value,
  sub,
  cls = "",
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  cls?: string;
}) {
  return (
    <div className="metric">
      <span>{label}</span>
      <b className={cls}>{value}</b>
      {sub && <small>{sub}</small>}
    </div>
  );
}
export function Num({
  label,
  value,
  update,
  step = 1,
  min = -1e6,
  max = 1e6,
}: {
  label: string;
  value: number;
  update: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
}) {
  const [v, edit] = useState(String(value));
  useEffect(() => edit(String(value)), [value]);
  return (
    <label>
      {label}
      <input
        type="number"
        step={step}
        min={min}
        max={max}
        value={v}
        onChange={(e) => {
          edit(e.target.value);
          if (e.target.value !== "" && e.target.validity.valid)
            update(+e.target.value);
        }}
        onBlur={() => edit(String(value))}
      />
    </label>
  );
}
export function empty(t: string) {
  return <div className="empty">{t}</div>;
}
