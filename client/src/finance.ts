import type { Contract } from "./market";
export type Right = "C" | "P";
export type Leg = { c: Contract; n: number };
export const pdf = (x: number) =>
  Math.exp((-x * x) / 2) / Math.sqrt(2 * Math.PI);
export function cdf(x: number) {
  const y = Math.abs(x),
    t = 1 / (1 + 0.2316419 * y);
  const p =
    pdf(y) *
    t *
    (0.31938153 +
      t *
        (-0.356563782 +
          t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x > 0 ? 1 - p : p;
}
export const days = (exp: string, from = Date.now()) =>
  Math.max(0, (Date.parse(exp + "T20:00Z") - from) / 86400000);
export function bs(
  s: number,
  k: number,
  t: number,
  v: number,
  r: number,
  q: number,
  right: Right,
) {
  const a = right === "C" ? 1 : -1,
    b = Math.exp(-r * t),
    u = Math.exp(-q * t),
    w = Math.sqrt(t);
  if (t <= 0 || v <= 0 || s <= 0)
    return {
      price: Math.max(0, a * (s * u - k * b)),
      delta: a * (s * u - k * b) > 0 ? a * u : 0,
      gamma: 0,
      theta: 0,
      vega: 0,
      rho: 0,
    };
  const d1 = (Math.log(s / k) + (r - q + (v * v) / 2) * t) / (v * w),
    d2 = d1 - v * w;
  const delta = a * u * cdf(a * d1),
    pv = a * k * b * cdf(a * d2),
    m = pdf(d1) * u;
  return {
    price: s * delta - pv,
    delta,
    gamma: m / (s * v * w),
    theta: ((-s * m * v) / (2 * w) - r * pv + q * s * delta) / 365,
    vega: (s * m * w) / 100,
    rho: (t * pv) / 100,
  };
}
export function iv(s: number, c: Contract, t: number, r: number, q: number) {
  if (s <= 0 || !c.ask || !c.bid || c.bid > c.ask || t <= 0) return null;
  const mid = (c.ask + c.bid) / 2,
    price = (v: number) => bs(s, c.strike, t, v, r, q, c.right).price;
  let lo = 0,
    hi = 6;
  if (price(0) >= mid || price(hi) <= mid) return null;
  for (let i = 0; i < 36; i++) {
    let v = (lo + hi) / 2;
    if (price(v) < mid) lo = v;
    else hi = v;
  }
  return (hi + lo) / 2;
}
export function payoff(legs: Leg[], s: number, fee: number) {
  return legs.reduce(
    (a, { c, n }) =>
      a +
      n *
        c.multiplier *
        (Math.max(0, (s - c.strike) * (c.right === "C" ? 1 : -1)) -
          (n > 0 ? c.ask! : c.bid!)) -
      fee * Math.abs(n),
    0,
  );
}
export function summary(legs: Leg[], fee: number) {
  const k = Array.from(new Set([0, ...legs.map((l) => l.c.strike)])).sort(
    (a, b) => a - b,
  );
  const tail = legs.reduce(
    (a, l) => a + (l.c.right === "C" ? l.n * l.c.multiplier : 0),
    0,
  );
  const cost = legs.reduce(
    (a, { c, n }) =>
      a + n * c.multiplier * (n > 0 ? c.ask! : c.bid!) + fee * Math.abs(n),
    0,
  );
  const p = k.map((x) => payoff(legs, x, fee)),
    roots: number[] = [];
  for (let i = 0; i < p.length; i++) {
    if (Math.abs(p[i]) < 1e-8) roots.push(k[i]);
    else if (p[i] * p[i + 1] < 0)
      roots.push(k[i] - (p[i] * (k[i + 1] - k[i])) / (p[i + 1] - p[i]));
  }
  if (tail * p.at(-1)! < 0) roots.push(k.at(-1)! - p.at(-1)! / tail);
  return {
    cost,
    loss: tail < 0 ? Infinity : Math.max(0, -Math.min(...p)),
    profit: tail > 0 ? Infinity : Math.max(...p),
    roots,
  };
}
export const usable = (c: Contract) =>
  !c.adjusted &&
  c.multiplier === 100 &&
  !!c.ask &&
  !!c.bid &&
  c.ask >= c.bid &&
  c.quality === "ok";
