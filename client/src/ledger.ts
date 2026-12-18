import { tr } from "./i18n.ts";
import { days, summary, usable, type Leg } from "./finance.ts";
import type { Contract } from "./market";
export type Position = {
  id: string;
  symbol: string;
  source: string;
  legs: Leg[];
  opened: string;
  fee: number;
  risk: number;
  cost: number;
  closed?: string;
  result?: number;
  exit?: number;
};
export function equity(all: Position[], capital: number) {
  const pnl = all.reduce((a, p) => a + (p.result ?? 0), 0),
    reserved = all.reduce((a, p) => a + (p.closed ? 0 : p.risk), 0);
  return { pnl, reserved, free: capital + pnl - reserved };
}
export function validate(
  legs: Leg[],
  fee: number,
  free: number,
  limit: number,
  halted: boolean,
) {
  const { loss } = summary(legs, fee);
  if (halted) return tr("New entries paused");
  if (
    !legs.length ||
    legs.some(
      (l) =>
        !usable(l.c) ||
        !Number.isInteger(l.n) ||
        !l.n ||
        Math.abs(l.n) > 100 ||
        !days(l.c.expiration) ||
        l.c.expiration !== legs[0].c.expiration,
    )
  )
    return tr("Invalid contract");
  if (!Number.isFinite(loss)) return tr("Unlimited risk");
  if (loss <= 0) return tr("Check quotes");
  if (loss > limit) return tr("Position limit exceeded");
  if (loss > free) return tr("Insufficient free capital");
  return "";
}
export function liquidation(p: Position, chain: Contract[]) {
  let exit = 0;
  for (const l of p.legs) {
    const c = chain.find((x) => x.contract === l.c.contract);
    if (!c || !usable(c) || !days(c.expiration)) return null;
    exit +=
      l.n * c.multiplier * (l.n > 0 ? c.bid! : c.ask!) - p.fee * Math.abs(l.n);
  }
  return { exit: +exit.toFixed(2), result: +(exit - p.cost).toFixed(2) };
}
