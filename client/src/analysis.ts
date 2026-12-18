export const defaults = {
  SMA: 20,
  EMA: 50,
  VWMA: 20,
  Bollinger: 20,
  Donchian: 20,
  RSI: 14,
  Level: 0,
};
export type Kind = keyof typeof defaults;
export type Indicator = { kind: Kind; n: number; color: string };
type Point = { close: number; high: number; low: number; volume: number };
export function lines(data: Point[], kind: Kind, n: number) {
  const out: number[][] = [[]];
  if (kind === "Level") return [data.map(() => n)];
  if (!Number.isInteger(n) || n < 1) return [];
  if (kind === "Donchian" || kind === "Bollinger") out.push([], []);
  let total = 0,
    sq = 0,
    weight = 0,
    weighted = 0,
    ema = 0,
    gain = 0,
    loss = 0;
  const hi: number[] = [],
    lo: number[] = [];
  data.forEach((b, i) => {
    const x = b.close;
    total += x;
    sq += x * x;
    weight += b.volume;
    weighted += x * b.volume;
    if (i >= n) {
      const old = data[i - n];
      total -= old.close;
      sq -= old.close ** 2;
      weight -= old.volume;
      weighted -= old.close * old.volume;
    }
    if (kind === "RSI") {
      if (!i) return;
      const change = x - data[i - 1].close;
      const g = Math.max(change, 0),
        l = Math.max(-change, 0);
      if (i <= n) {
        gain += g / n;
        loss += l / n;
      } else {
        gain = (gain * (n - 1) + g) / n;
        loss = (loss * (n - 1) + l) / n;
      }
      if (i >= n)
        out[0].push(gain + loss === 0 ? 50 : (100 * gain) / (gain + loss));
      return;
    }
    if (kind === "Donchian") {
      while (hi.length && data[hi.at(-1)!].high <= b.high) hi.pop();
      while (lo.length && data[lo.at(-1)!].low >= b.low) lo.pop();
      hi.push(i);
      lo.push(i);
      if (hi[0] <= i - n) hi.shift();
      if (lo[0] <= i - n) lo.shift();
    }
    if (i < n - 1) return;
    const avg = total / n;
    if (kind === "SMA") out[0].push(avg);
    if (kind === "EMA") {
      ema = i === n - 1 ? avg : ema + (2 / (n + 1)) * (x - ema);
      out[0].push(ema);
    }
    if (kind === "VWMA") out[0].push(weight > 0 ? weighted / weight : NaN);
    if (kind === "Bollinger") {
      const band = 2 * Math.sqrt(Math.max(0, sq / n - avg * avg));
      out[0].push(avg);
      out[1].push(avg + band);
      out[2].push(avg - band);
    }
    if (kind === "Donchian") {
      const a = data[hi[0]].high,
        b = data[lo[0]].low;
      out[0].push((a + b) / 2);
      out[1].push(a);
      out[2].push(b);
    }
  });
  return out;
}
