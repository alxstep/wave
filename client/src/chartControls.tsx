import { tr } from "./i18n.ts";
import { useState } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { set, useDesk } from "./core";
import { defaults, type Kind, type Indicator } from "./analysis";
import { groups } from "./intervals";
import { fast, labelFrame } from "./frames";

export function FrameSelect() {
  const { frame, source } = useDesk();
  const sim = source === "sim";
  return (
    <label className="compact-control">
      {tr("Interval")}{" "}
      <select
        aria-label={tr("Timeframe")}
        value={frame}
        onChange={(e) => set({ frame: e.target.value })}
      >
        {!Object.values(groups).flat().includes(frame) && (
          <option value={frame}>{labelFrame(frame)}</option>
        )}
        {Object.entries(groups).map(([name, items]) => (
          <optgroup key={name} label={name}>
            {items.map((f) => (
              <option
                key={f}
                value={f}
                disabled={
                  (source === "schwab" && fast(f)) ||
                  (sim && !/[dwMy]$/.test(f))
                }
              >
                {labelFrame(f)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}
export function RangeSelect({
  value,
  onChange,
  label = tr("Bars"),
}: {
  value: number;
  onChange: (n: number) => void;
  label?: string;
}) {
  return (
    <label className="compact-control">
      {label}
      <select
        aria-label={tr("Number of points")}
        value={value}
        onChange={(e) => onChange(+e.target.value)}
      >
        {[30, 90, 180, 0].map((n) => (
          <option key={n} value={n}>
            {n || tr("All")}
          </option>
        ))}
      </select>
    </label>
  );
}
const names: Record<Kind, string> = {
  SMA: tr("SMA · Simple moving average"),
  EMA: tr("EMA · Exponential moving average"),
  VWMA: tr("VWMA · Volume-weighted moving average"),
  Bollinger: tr("Bollinger Bands · 2σ"),
  Donchian: tr("Donchian channel"),
  RSI: tr("RSI · Relative strength index"),
  Level: tr("Horizontal line"),
};
const colors = [
  "#8870f4",
  "#ea9830",
  "#009e92",
  "#418bee",
  "#e0517b",
  "#8d74e5",
  "#d25946",
];
export function IndicatorEditor({
  count,
  price,
}: {
  count: number;
  price: number;
}) {
  const { indicators } = useDesk();
  const [kind, select] = useState<Kind>("EMA"),
    [val, change] = useState(""),
    [color, paint] = useState(colors[1]);
  const fallback = kind === "Level" ? price : defaults[kind];
  const [index, edit] = useState(-1);
  const reset = () => {
    edit(-1);
    change("");
    paint(colors[(indicators.length + 1) % colors.length]);
  };
  return (
    <div className="indicator-editor">
      <form
        className="bar"
        onSubmit={(e) => {
          e.preventDefault();
          const item: Indicator = { kind, n: val ? +val : fallback, color };
          set({
            indicators:
              index < 0
                ? [...indicators, item]
                : indicators.map((a, i) => (i === index ? item : a)),
          });
          reset();
        }}
      >
        <label>
          {tr("Tool")}{" "}
          <select
            value={kind}
            onChange={(e) => {
              select(e.target.value as Kind);
              change("");
              paint(colors[Object.keys(names).indexOf(e.target.value)]);
            }}
          >
            {(Object.keys(names) as Kind[]).map((k) => (
              <option value={k} key={k}>
                {names[k]}
              </option>
            ))}
          </select>
        </label>
        <label>
          {kind === "Level" ? tr("Price") : tr("Period")}
          <input
            type="number"
            min={kind === "Level" ? 0 : 1}
            max={kind === "Level" ? undefined : 400}
            step={kind === "Level" ? "any" : 1}
            value={val}
            placeholder={String(fallback)}
            onChange={(e) => change(e.target.value)}
          />
        </label>
        <label>
          {tr("Color")}{" "}
          <input
            type="color"
            value={color}
            onChange={(e) => paint(e.target.value)}
          />
        </label>
        <button className="primary">
          {index < 0 ? tr("Add") : tr("Apply")}
        </button>
        {index >= 0 && (
          <button type="button" onClick={reset}>
            {tr("Cancel")}{" "}
          </button>
        )}
      </form>
      <small>
        {kind === "Level"
          ? tr("Leave the price blank to use the last close.")
          : tr("Enter 1 to 400 bars. Leave blank to use ") + fallback + "."}
      </small>
      {indicators.length > 0 && (
        <div className="bar">
          {indicators.map((a, i) => (
            <span className="study-chip" key={i}>
              <button
                title={tr("Edit")}
                onClick={() => {
                  edit(i);
                  select(a.kind);
                  change(String(a.n));
                  paint(a.color);
                }}
              >
                <i style={{ background: a.color }} />
                {a.kind === "Level" ? tr("Level") : a.kind} {a.n}
                {a.kind !== "Level" && count < a.n + (a.kind === "RSI" ? 1 : 0)
                  ? tr(" · insufficient data")
                  : ""}
              </button>
              <button
                title={tr("Remove tool")}
                onClick={() => {
                  set({ indicators: indicators.filter((_, j) => i !== j) });
                  reset();
                }}
              >
                <X size={14} />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
export function IndicatorButton({
  open,
  toggle,
}: {
  open: boolean;
  toggle: () => void;
}) {
  const count = useDesk((s) => s.indicators.length);
  return (
    <button
      type="button"
      className={open ? "selected" : ""}
      aria-expanded={open}
      onClick={toggle}
    >
      <SlidersHorizontal size={15} />
      {tr("Indicators")}
      {count ? " · " + count : ""}
    </button>
  );
}
