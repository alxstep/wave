import { tr } from "./i18n.ts";
export const ranges: Record<string, number> = {
  t: 100000,
  s: 59,
  m: 59,
  h: 24,
  d: 365,
  w: 52,
  M: 12,
  y: 10,
};
export const units: Record<string, string> = {
  t: tr("Trades"),
  s: tr("Seconds"),
  m: tr("Minutes"),
  h: tr("Hours"),
  d: tr("Days"),
  w: tr("Weeks"),
  M: tr("Months"),
  y: tr("Years"),
};
const suffix: Record<string, string> = {
  t: tr("ticks"),
  s: tr("sec"),
  m: tr("min"),
  h: tr("hr"),
  d: tr("d"),
  w: tr("wk"),
  M: tr("mo"),
  y: tr("yr"),
};
const special: Record<string, string> = {
  "1t": tr("Ticks"),
  "1d": tr("1 day"),
  "1w": tr("1 week"),
  "1M": tr("1 month"),
  "3M": tr("Quarter"),
  "6M": tr("6 months"),
  "1y": tr("1 year"),
};
export const labelFrame = (f: string) =>
  special[f] || f.slice(0, -1) + " " + suffix[f.slice(-1)];
export const fast = (f: string) => /[ts]$/.test(f);
export const intraday = (f: string) => /[tsmh]$/.test(f);
export const batch = 150;
export function windowParams(
  count: number,
  offset = 0,
): Record<string, string> {
  return { limit: String(count), tail: "true", offset: String(offset) };
}
export function frameTime(t: string, f: string) {
  return t.slice(11, f.endsWith("t") ? 29 : f.endsWith("s") ? 19 : 16);
}
export function hint(f: string, src: string) {
  const u = f.slice(-1);
  if (f === "1t")
    return tr(
      "One tick is one trade. The chart shows trades in sequence. The tape shows exact UTC timestamps.",
    );
  if (u === "t")
    return (
      tr("Each bar contains ") +
      f.slice(0, -1) +
      tr(
        " trades. Counting restarts each day in New York. Incomplete groups are omitted.",
      )
    );
  if (u === "s")
    return tr(
      "Second bars are built from trades. Intervals without trades are skipped.",
    );
  if (f === "1d") return tr("Daily bars use New York dates.");
  if (!intraday(f))
    return tr(
      "The server groups daily bars by the New York calendar. The first and last groups may be incomplete.",
    );
  if (
    f === "1m" ||
    (u === "m" &&
      (src === "alpaca" ||
        (src === "schwab" && ["5m", "10m", "15m", "30m"].includes(f))))
  )
    return (
      tr("Wave checks local data first. For missing dates it requests ") +
      labelFrame(f) +
      tr(". Dates use New York time.")
    );
  return tr(
    "The server combines compatible shorter intervals. The regular session starts at 9:30 a.m. New York time.",
  );
}
