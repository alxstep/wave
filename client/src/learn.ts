import type { Bar } from "./market";
import { bs } from "./finance.ts";
import { backtest } from "./research.ts";

export type Params = {
  threshold: number;
  allocation: number;
  bps: number;
  warm: number;
  capital: number;
  mode: string;
  limit: number;
  vol: number;
  fee: number;
  rate: number;
  div: number;
};
export function train(bars: Bar[], warm: number) {
  const weights = [0, 0, 0, 0, 0];
  const clamp = (n: number) => Math.max(-3, Math.min(n, 3));
  const features = bars.map(({ close }, i) =>
    i < 20
      ? []
      : [
          1,
          ...[1, 5, 20].map((n) =>
            clamp((Math.log(close / bars[i - n].close) * 80) / Math.sqrt(n)),
          ),
          clamp((close / bars[i].open - 1) * 100),
        ],
  );
  const predict = (x: number[]) =>
    1 / (1 + Math.exp(-x.reduce((a, v, n) => a + v * weights[n], 0)));
  const target = (i: number) => Number(bars[i + 2].open > bars[i + 1].open);
  let hits = 0,
    brier = 0,
    count = 0,
    positive = 0;
  const probs = bars.map((_, i) => {
    // Target for signal i-2 becomes observable at this session's open.
    if (i < 22) return 0.5;
    const x = features[i - 2],
      error = target(i - 2) - predict(x);
    x.forEach((value, n) => {
      weights[n] = weights[n] * 0.999 + 0.04 * value * error;
    });
    return predict(features[i]);
  });
  for (let i = warm; i < bars.length - 2; i++) {
    const truth = target(i);
    positive += truth;
    hits += Number(Number(probs[i] >= 0.5) === truth);
    brier += (truth - probs[i]) ** 2;
    count++;
  }
  return {
    probs,
    weights,
    hit: (100 * hits) / count,
    base: (100 * positive) / count,
    brier: brier / count,
    count,
  };
}
export function simulate(bars: Bar[], p: Params) {
  const model = train(bars, p.warm),
    h = p.threshold / 100;
  const decisions = model.probs.map((v, i) =>
    i < p.warm ? 0 : v >= h ? 1 : v <= 1 - h ? -1 : 0,
  );
  const signals = decisions.map((v) => v === 1);
  if (p.mode === "stock")
    return {
      model,
      decisions,
      result: backtest(bars, signals, p.capital, p.bps, p.allocation),
    };
  let cash = p.capital,
    peak = cash,
    dd = 0,
    k = 0,
    side = 0,
    buy = 0,
    qty = 0,
    expiry = 0;
  const results: number[] = [],
    orders: ReturnType<typeof backtest>["orders"] = [];
  const price = (s: number, t: number) =>
    bs(s, k, t, p.vol / 100, p.rate / 100, p.div / 100, side === 1 ? "C" : "P")
      .price;
  const curve = bars.map((b, i) => {
    const now = Date.parse(b.event_at);
    if (qty && now >= expiry) {
      const value = price(b.close, 0);
      cash += value * 100 * qty;
      results.push(value * 100 * qty - buy);
      orders.push({ i, side: "EXP", price: value, qty });
      qty = 0;
    } else if (!qty && decisions[i - 1]) {
      side = decisions[i - 1];
      k = b.open;
      const premium = price(k, 14 / 365),
        cost = premium * 100 * (1 + p.bps / 10000) + p.fee;
      qty =
        cost > 0
          ? Math.min(
              100,
              Math.floor(Math.min(p.limit, (cash * p.allocation) / 100) / cost),
            )
          : 0;
      if (qty > 0) {
        expiry = now + 14 * 86400000;
        buy = cost * qty;
        cash -= buy;
        orders.push({
          i,
          side: side === 1 ? "CALL" : "PUT",
          price: premium,
          qty,
        });
      }
    }
    const total =
      cash +
      (qty ? price(b.close, (expiry - now) / (365 * 86400000)) * 100 * qty : 0);
    peak = Math.max(peak, total);
    dd = Math.max(dd, 1 - total / peak);
    return total;
  });
  return {
    model,
    decisions,
    result: {
      curve,
      orders,
      dd: dd * 100,
      net: curve.at(-1)! - p.capital,
      sharpe: NaN,
      win: (100 * results.filter((x) => x > 0).length) / results.length,
      count: results.length,
      qty,
    },
  };
}
