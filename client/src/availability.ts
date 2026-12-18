// Only flag the cash index. ETF/ETN symbols and derivatives are distinct.
export function unsupportedVix(source: string, symbol: string) {
  return source === "alpaca" && /^[\^$]?VIX$/i.test(symbol.trim());
}
export const vixNotice =
  "Индекс VIX недоступен через Alpaca IEX. Для него нужны значения индекса Cboe.";
export function jobOutcome(job: {
  state: string;
  fetched: number;
  output_count?: number | null;
  local_days?: number;
  error?: string | null;
  request: { symbol: string; source: string };
}) {
  const { source, symbol } = job.request;
  const missing =
    job.state === "no_data" ||
    (job.state === "done" && job.fetched === 0 && !job.output_count);
  const unsupported = unsupportedVix(source, symbol);
  return {
    warn: !!job.error || missing,
    status:
      job.error ||
      (missing
        ? unsupported
          ? "VIX недоступен через IEX"
          : "Нет данных за период"
        : job.state === "removed"
          ? "Удалено"
          : job.state === "done" && !job.fetched && job.output_count
            ? "Из базы"
            : job.state),
    unsupported,
  };
}
