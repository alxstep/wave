import type { Bar } from "./market";
export function average(xs: number[], n: number) {
  let sum = 0;
  return xs.map((v, i) => {
    sum += v - (i >= n ? xs[i - n] : 0);
    return sum / Math.min(i + 1, n);
  });
}
export function rules(
  xs: number[],
  fast: number,
  slow: number,
  reverse = false,
) {
  const f = average(xs, fast),
    s = average(xs, slow);
  return xs.map(
    (_, i) => i >= slow - 1 && (reverse ? f[i] < s[i] : f[i] > s[i]),
  );
}
export function backtest(
  bars: Bar[],
  signals: boolean[],
  capital: number,
  bps: number,
  allocation = 100,
) {
  let cash = capital,
    qty = 0,
    peak = capital,
    dd = 0,
    entry = 0;
  const factors: number[] = [],
    tradeResults: number[] = [],
    cost = bps / 10000;
  const orders: { i: number; side: string; price: number; qty: number }[] = [];
  let previous = capital;
  const curve = bars.map((bar, i) => {
    const hold = !!signals[i - 1];
    if (hold && !qty) {
      entry = (cash * allocation) / 100;
      qty = entry / (bar.open * (1 + cost));
      cash -= entry;
      orders.push({ i, side: "BUY", price: bar.open, qty });
    } else if (!hold && qty) {
      const proceeds = qty * bar.open * (1 - cost);
      cash += proceeds;
      tradeResults.push(proceeds - entry);
      orders.push({ i, side: "SELL", price: bar.open, qty });
      qty = 0;
    }
    const equity = cash + qty * bar.close;
    peak = Math.max(peak, equity);
    dd = Math.max(dd, 1 - equity / peak);
    if (i > 0) factors.push(equity / previous - 1);
    previous = equity;
    return equity;
  });
  const mean = factors.reduce((a, b) => a + b, 0) / factors.length;
  const sd = Math.sqrt(
    factors.reduce((a, b) => a + (b - mean) ** 2, 0) / (factors.length - 1),
  );
  return {
    curve,
    orders,
    dd: 100 * dd,
    net: previous - capital,
    sharpe: sd > 0 ? (mean / sd) * Math.sqrt(252) : NaN,
    win: (tradeResults.filter((x) => x > 0).length * 100) / tradeResults.length,
    count: tradeResults.length,
    qty,
  };
}
import { bs } from "./finance.ts";
export function calls(
  bars: Bar[],
  signals: boolean[],
  capital: number,
  bps: number,
  vol: number,
  rate: number,
  div: number,
  fee: number,
) {
  let cash = capital,
    peak = capital,
    dd = 0,
    qty = 0,
    k = 0,
    expiry = 0,
    buy = 0;
  const results: number[] = [],
    orders: { i: number; side: string; price: number; qty: number }[] = [];
  const curve = bars.map((bar, i) => {
    const stamp = Date.parse(bar.event_at),
      cost = bps / 10000;
    if (qty && stamp >= expiry) {
      const price = Math.max(0, bar.close - k);
      cash += price * 100;
      results.push(price * 100 - buy);
      qty = 0;
      orders.push({ i, side: "EXP", price, qty: 1 });
    } else if (!qty && signals[i - 1]) {
      k = bar.open;
      expiry = stamp + 30 * 86400000;
      const price = bs(
        k,
        k,
        30 / 365,
        vol / 100,
        rate / 100,
        div / 100,
        "C",
      ).price;
      buy = price * 100 * (1 + cost) + fee;
      if (buy <= cash) {
        qty = 1;
        cash -= buy;
        orders.push({ i, side: "CALL", price, qty });
      }
    }
    const equity =
      cash +
      (qty
        ? 100 *
          bs(
            bar.close,
            k,
            (expiry - stamp) / (365 * 86400000),
            vol / 100,
            rate / 100,
            div / 100,
            "C",
          ).price
        : 0);
    peak = Math.max(peak, equity);
    dd = Math.max(dd, 1 - equity / peak);
    return equity;
  });
  return {
    curve,
    orders,
    dd: dd * 100,
    net: curve.at(-1)! - capital,
    sharpe: NaN,
    win: (100 * results.filter((x) => x > 0).length) / results.length,
    count: results.length,
    qty,
  };
}
