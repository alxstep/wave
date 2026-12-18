import { tr } from "./i18n.ts";
import { useEffect, useRef, useState } from "react";
import { notify, useDesk } from "./core";
import type { Bar, Market } from "./market";
import { batch, windowParams } from "./frames";

type Slice = { bars: Bar[]; offset: number; more: boolean; snapshot: string };
export function useHistory(m: Market) {
  const { start, end } = useDesk();
  const [archive, save] = useState<Slice | null>(null);
  const [busy, mark] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const [jump, move] = useState(0);
  const current = archive ?? {
    bars: m.bars,
    offset: 0,
    more: m.more,
    snapshot: m.snapshot,
  };
  const { bars, offset, more, snapshot } = current;
  useEffect(() => () => pending.current?.abort(), []);
  function reset() {
    pending.current?.abort();
    pending.current = null;
    save(null);
    mark(false);
    move((x) => x + 1);
  }
  async function load(older: boolean, manual = false) {
    if (pending.current || m.sim || (older ? !more : !offset)) return;
    const take = older ? batch : Math.min(batch, offset);
    const cursor = older ? offset + bars.length : offset - take;
    const ctrl = new AbortController();
    pending.current = ctrl;
    mark(true);
    try {
      const q = new URLSearchParams({
        source: m.source,
        symbol: m.symbol,
        start,
        end,
        frame: m.frame,
        ...windowParams(take + 1, cursor),
        as_of: snapshot,
      });
      const res = await fetch("/v1/bars?" + q, {
        signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(46000)]),
      });
      if (!res.ok) throw Error("history");
      const data = await res.json();
      if (ctrl.signal.aborted) return;
      const next: Bar[] = data.rows.slice(-take);
      if (!next.length) {
        save({ ...current, more: false });
        return;
      }
      const skip = manual
        ? bars.length
        : Math.max(0, bars.length + next.length - batch * 4);
      const updated = older
        ? [...next, ...bars.slice(0, bars.length - skip)]
        : [...bars.slice(skip), ...next];
      save({
        bars: updated,
        offset: older ? offset + skip : cursor,
        more: older ? data.rows.length > batch : more || skip > 0,
        snapshot,
      });
      if (manual) move((x) => x + 1);
    } catch {
      if (!ctrl.signal.aborted)
        notify(tr("Could not load more history. Please try again."));
    } finally {
      if (pending.current === ctrl) {
        pending.current = null;
        mark(false);
      }
    }
  }
  async function all() {
    if (m.sim || (!m.more && !archive)) return true;
    if (pending.current) return false;
    const ctrl = new AbortController();
    pending.current = ctrl;
    mark(true);
    try {
      const parts: Bar[][] = [m.bars];
      let cursor = m.bars.length;
      while (m.more) {
        const q = new URLSearchParams({
          source: m.source,
          symbol: m.symbol,
          start,
          end,
          frame: m.frame,
          ...windowParams(10000, cursor),
          as_of: m.snapshot,
        });
        const res = await fetch("/v1/bars?" + q, {
          signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(46000)]),
        });
        if (!res.ok) throw Error();
        const data = await res.json();
        if (ctrl.signal.aborted) return false;
        parts.push(data.rows);
        cursor += data.rows.length;
        if (data.rows.length < 10000) break;
      }
      save({
        bars: parts.reverse().flat(),
        offset: 0,
        more: false,
        snapshot: m.snapshot,
      });
      move((x) => x + 1);
      return true;
    } catch {
      if (!ctrl.signal.aborted) notify(tr("Could not load the full period."));
      return false;
    } finally {
      if (pending.current === ctrl) {
        mark(false);
        pending.current = null;
      }
    }
  }
  return {
    bars,
    offset,
    more,
    busy,
    jump,
    reset,
    load,
    all,
    archive: !!archive,
  };
}
