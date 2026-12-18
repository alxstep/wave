export function csvText(rows: object[]) {
  const columns = Object.keys(rows[0] || {});
  function quote(value: unknown) {
    const s = value == null ? "" : String(value);
    const safe =
      typeof value === "string" && /^\s*[=+@-]/.test(s) ? "'" + s : s;
    return '"' + safe.replaceAll('"', '""') + '"';
  }
  return [
    columns.map(quote).join(","),
    ...rows.map((r) =>
      columns.map((k) => quote((r as Record<string, unknown>)[k])).join(","),
    ),
  ].join("\r\n");
}
export function download(file: string, rows: object[]) {
  if (!rows.length) return;
  const url = URL.createObjectURL(
    new Blob(["\uFEFF", csvText(rows)], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = file + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
