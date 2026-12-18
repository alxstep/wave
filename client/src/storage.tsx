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
    r.frame ? labelFrame(r.frame) : "Снимки опционов";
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
      if (!r.ok) throw Error(res.detail || "Не удалось удалить данные.");
      confirm(null);
      client.removeQueries({
        predicate: (q) => /^\/v1\/(bars|chain)\?/.test(String(q.queryKey[0])),
      });
      await client.invalidateQueries();
      notify(
        res.unlinked_failed
          ? "Данные исключены из каталога. Для удаления файлов проверьте права на диске."
          : "Выбранный ряд удалён",
      );
    } catch (e) {
      fail(String(e));
    } finally {
      lock(false);
    }
  }
  return (
    <Panel
      title="Сохранённые данные"
      tools={<button onClick={() => inventory.refetch()}>Обновить</button>}
    >
      {inventory.isError ? (
        <p className="loss">
          Для управления хранилищем нужен сервер Wave 0.4.0.
        </p>
      ) : (
        <>
          <div className="bar disk-path">
            <Database size={15} />
            {inventory.data?.directory ?? "Проверка каталога…"}
          </div>
          {pending && (
            <div
              className="delete-box"
              role="alertdialog"
              aria-label="Удаление данных"
            >
              <strong>
                Удалить {pending.symbol} · {sources[pending.source]} ·{" "}
                {label(pending)}?
              </strong>
              <div>
                {pending.start} — {pending.end} · {fmt(pending.stored, 0)}{" "}
                записей со всеми ревизиями. Удаление необратимо. Зависимые
                графики могут стать недоступны. Другие ряды, ключи и портфель
                сохранятся.
              </div>
              {error && <div className="loss">{error}</div>}
              <div className="bar">
                <button disabled={busy} onClick={() => confirm(null)}>
                  Отмена
                </button>
                <button
                  className="danger"
                  disabled={busy}
                  onClick={() => remove(pending)}
                >
                  Удалить окончательно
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
                      "Тикер",
                      "Источник",
                      "Хранится",
                      "Первая дата",
                      "Последняя дата",
                      "Записей на диске",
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
                          Удалить
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>Пока нет сохранённых рядов.</p>
          )}
        </>
      )}
    </Panel>
  );
}
