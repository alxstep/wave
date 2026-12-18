import { tr, message, jobState } from "./i18n.ts";
// Only flag the cash index. ETF/ETN symbols and derivatives are distinct.
export function unsupportedVix(source: string, symbol: string) {
  return source === "alpaca" && /^[\^$]?VIX$/i.test(symbol.trim());
}
export const vixNotice = tr(
  "Alpaca IEX does not provide the VIX index. Use a Cboe index data feed.",
);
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
      message(job.error) ||
      (missing
        ? unsupported
          ? tr("VIX unavailable on IEX")
          : tr("No data for this period")
        : job.state === "removed"
          ? tr("Deleted")
          : job.state === "done" && !job.fetched && job.output_count
            ? tr("From storage")
            : jobState(job.state)),
    unsupported,
  };
}
