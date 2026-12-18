import { tr } from "./i18n.ts";
import { FrameSelect, RangeSelect } from "./chartControls";
import { useState } from "react";
import { fmt } from "./core";
export function Plot({
  series,
  sets,
  x,
  marker,
  zero = true,
  labels,
}: {
  series?: "market" | "dates" | "daily";
  sets: { title: string; values: number[]; color: string }[];
  x: number[];
  marker?: number;
  zero?: boolean;
  labels?: string[];
}) {
  const [span, select] = useState(0);
  if (series && span) {
    x = x.slice(-span);
    labels = labels?.slice(-span);
    sets = sets.map((a) => ({ ...a, values: a.values.slice(-span) }));
  }
  const [idx, hover] = useState(-1);
  const all = sets.flatMap((z) => z.values).filter(Number.isFinite);
  if (!all.length || !x.length) return null;
  const lo = Math.min(...all, zero ? 0 : Infinity),
    hi = Math.max(...all, zero ? 0 : -Infinity),
    range = hi - lo || 1;
  const start = Math.min(...x),
    max = Math.max(...x),
    X = (v: number) => 88 + (770 * (v - start)) / (max - start || 1),
    Y = (v: number) => 212 - (183 * (v - lo)) / range;
  const i = Math.min(idx, x.length - 1);
  return (
    <div className="plot">
      {series && (
        <div className="bar charttools">
          {series === "market" ? (
            <FrameSelect />
          ) : series === "daily" ? (
            <small>{tr("Daily model")}</small>
          ) : (
            <small>{tr("Publication dates")}</small>
          )}
          <RangeSelect
            label={tr("Points")}
            value={span}
            onChange={(n) => {
              select(n);
              hover(-1);
            }}
          />
        </div>
      )}
      <div className="bar">
        {sets.map((z) => (
          <span style={{ color: z.color }} key={z.title}>
            ● {z.title} {i >= 0 && fmt(z.values[i])}
          </span>
        ))}
        {i >= 0 && <b>{labels?.[i] ?? fmt(x[i])}</b>}
      </div>
      <svg
        viewBox="0 0 900 252"
        onMouseMove={(e) => {
          const a = e.currentTarget.getBoundingClientRect(),
            v =
              start +
              ((((e.clientX - a.left) * 900) / a.width - 88) / 770) *
                (max - start);
          hover(
            x.reduce(
              (m, k, j) => (Math.abs(k - v) < Math.abs(x[m] - v) ? j : m),
              0,
            ),
          );
        }}
        onMouseLeave={() => hover(-1)}
      >
        {[0, 1, 2, 3, 4].map((j) => {
          const v = lo + (j / 4) * range,
            n = Math.round((j / 4) * (x.length - 1));
          return (
            <g key={j}>
              <path d={"M88 " + Y(v) + " h770"} stroke="var(--line)" />
              <text textAnchor="end" x={81} y={Y(v) + 4}>
                {fmt(v, Math.abs(v) > 1000 ? 0 : 2)}
              </text>
              {(x.length >= 5 || j === 0 || (j === 4 && x.length > 1)) && (
                <text textAnchor="middle" x={X(x[n])} y={238}>
                  {labels?.[n] ?? fmt(x[n])}
                </text>
              )}
            </g>
          );
        })}
        {zero && <path stroke="var(--sub)" d={"M88 " + Y(0) + " h770"} />}
        {marker != null && marker >= start && marker <= max && (
          <path
            strokeDasharray="4 4"
            stroke="var(--sub)"
            d={"M" + X(marker) + " 16 V214"}
          />
        )}
        {sets.map((z) => (
          <polyline
            key={z.title}
            fill="none"
            stroke={z.color}
            strokeWidth="2.5"
            strokeLinejoin="round"
            points={z.values.map((v, j) => X(x[j]) + "," + Y(v)).join(" ")}
          />
        ))}
        {i >= 0 && (
          <path stroke="var(--accent)" d={"M" + X(x[i]) + " 16 V214"} />
        )}
      </svg>
    </div>
  );
}
