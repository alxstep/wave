import { tr } from "./i18n.ts";
export type Flow = {
  market: string;
  asof: string;
  published: string;
  group: string;
  long: number;
  short: number;
  oi: number;
};
export function parse(text: string) {
  const rows = text.trim().split(/\r?\n/),
    seen = new Set<string>();
  if (rows.shift()?.trim() !== "market,asof,published,group,long,short,oi")
    throw Error(tr("Use the columns in the template"));
  if (rows.length < 1 || rows.length > 5000)
    throw Error(tr("Use 1 to 5,000 rows"));
  return rows
    .map((s, i) => {
      const cells = s.split(",").map((x) => x.trim()),
        [market, asof, published, group, l, h, o] = cells;
      const key = [market, asof, group].join(",");
      if (
        cells.length !== 7 ||
        !market ||
        !group ||
        !/^\d{4}-\d\d-\d\d$/.test(asof) ||
        !Number.isFinite(Date.parse(asof)) ||
        new Date(asof).toISOString().slice(0, 10) !== asof ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?Z$/.test(published) ||
        !(Date.parse(published) >= Date.parse(asof)) ||
        ![l, h, o].every((v) => /^\d+$/.test(v) && Number.isSafeInteger(+v)) ||
        +o <= 0 ||
        +h > +o ||
        +l > +o ||
        seen.has(key)
      )
        throw Error(tr("Check row ") + (i + 2));
      seen.add(key);
      return { market, asof, published, group, long: +l, short: +h, oi: +o };
    })
    .sort((a, b) => a.asof.localeCompare(b.asof));
}
export function regime(xs: number[]) {
  const data = xs.slice(-60),
    last = data.at(-1)!;
  const change = 100 * (last / data.at(-21)! - 1),
    drawdown = (1 - last / Math.max(...data)) * 100;
  const returns = data
    .slice(-21)
    .map((x) => Math.log(x))
    .map((x, i, a) => x - a[i - 1])
    .slice(1);
  const mean = returns.reduce((a, b) => a + b, 0) / 20;
  const vol =
    100 *
    Math.sqrt((252 * returns.reduce((a, b) => a + (b - mean) ** 2, 0)) / 19);
  const label =
    drawdown >= 20
      ? tr("Deep drawdown")
      : drawdown >= 10 || vol >= 35
        ? tr("Stress")
        : change <= -3
          ? tr("Downtrend")
          : change >= 3
            ? tr("Uptrend")
            : tr("Sideways");
  return { vol, drawdown, change, label };
}
