import { tr, message } from "./i18n.ts";
import { useState } from "react";
import { Database, Trash2 } from "lucide-react";
import {
  Panel,
  useAPI,
  client,
  set,
  ticker,
  fmt,
  sources,
  notify,
} from "./core";
import { labelFrame } from "./frames";
type Saved = {
  symbol: string;
  source: string;
  frame: string;
  kind: string;
  start: string;
  end: string;
  stored: number;
  revision: number;
};
export function Storage() {
  const inventory = useAPI("/v1/storage", 12000);
  const [pending, confirm] = useState<Saved | null>(null),
    [busy, lock] = useState(false),
    [error, fail] = useState("");
  const list: Saved[] = inventory.data?.series ?? [];
  const label = (r: Saved) =>
    r.frame ? labelFrame(r.frame) : tr("Option snapshots");
  async function remove(row: Saved) {
    lock(true);
    fail("");
    const { source, symbol, frame, kind, revision } = row;
    try {
      const r = await fetch("/v1/storage/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Volna-UI": "1" },
        body: JSON.stringify({ source, symbol, frame, kind, revision }),
      });
      const res = await r.json();
      if (!r.ok)
        throw Error(message(res.detail) || tr("Could not delete data."));
      confirm(null);
      client.removeQueries({
        predicate: (q) => /^\/v1\/(bars|chain)\?/.test(String(q.queryKey[0])),
      });
      await client.invalidateQueries();
      notify(
        res.unlinked_failed
          ? tr(
              "Data removed from the catalog. Check disk permissions to delete the files.",
            )
          : tr("Selected series deleted"),
      );
    } catch (e) {
      fail(String(e));
    } finally {
      lock(false);
    }
  }
  return (
    <Panel
      title={tr("Saved data")}
      tools={
        <button onClick={() => inventory.refetch()}>{tr("Refresh")}</button>
      }
    >
      {inventory.isError ? (
        <p className="loss">
          {tr("Storage management requires Wave server 0.4.0 or later.")}{" "}
        </p>
      ) : (
        <>
          <div className="bar disk-path">
            <Database size={15} />
            {inventory.data?.directory ?? tr("Checking catalog…")}
          </div>
          {pending && (
            <div
              className="delete-box"
              role="alertdialog"
              aria-label={tr("Delete data")}
            >
              <strong>
                {tr("Delete")} {pending.symbol} · {sources[pending.source]} ·{" "}
                {label(pending)}?
              </strong>
              <div>
                {pending.start} — {pending.end} · {fmt(pending.stored, 0)}{" "}
                {tr(
                  "records including all revisions. Deletion is permanent. Charts using this series may become unavailable. Other series, keys and the portfolio will be kept.",
                )}{" "}
              </div>
              {error && <div className="loss">{error}</div>}
              <div className="bar">
                <button disabled={busy} onClick={() => confirm(null)}>
                  {tr("Cancel")}{" "}
                </button>
                <button
                  className="danger"
                  disabled={busy}
                  onClick={() => remove(pending)}
                >
                  {tr("Delete permanently")}{" "}
                </button>
              </div>
            </div>
          )}
          {list.length ? (
            <div className="scroll stored">
              <table>
                <thead>
                  <tr>
                    {[
                      tr("Symbol"),
                      tr("Source"),
                      tr("Stored interval"),
                      tr("First date"),
                      tr("Last date"),
                      tr("Records on disk"),
                      "",
                    ].map((k) => (
                      <th key={k}>{k}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {list.map((r) => (
                    <tr key={r.revision}>
                      <td>
                        <button
                          onClick={() => {
                            set({
                              source: r.source,
                              ...(r.frame
                                ? { frame: r.frame, start: r.start, end: r.end }
                                : { frame: "1d" }),
                            });
                            ticker(r.symbol);
                            location.hash = "market";
                          }}
                        >
                          {r.symbol}
                        </button>
                      </td>
                      <td>{sources[r.source]}</td>
                      <td>{label(r)}</td>
                      <td>{r.start}</td>
                      <td>{r.end}</td>
                      <td>{fmt(r.stored, 0)}</td>
                      <td>
                        <button
                          className="danger"
                          disabled={busy}
                          onClick={() => {
                            fail("");
                            confirm(r);
                            requestAnimationFrame(() =>
                              document
                                .querySelector<HTMLButtonElement>(
                                  ".delete-box button",
                                )
                                ?.focus(),
                            );
                          }}
                        >
                          <Trash2 />
                          {tr("Delete")}{" "}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>{tr("No saved series yet.")}</p>
          )}
        </>
      )}
    </Panel>
  );
}
