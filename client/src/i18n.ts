import { russian } from "./locales/ru.ts";

const preference = "wave.language";
export function supportedLanguage(value: unknown): "en" | "ru" {
  return value === "ru" ? "ru" : "en";
}

function loadPreference() {
  try {
    return supportedLanguage(
      typeof window === "undefined"
        ? null
        : window.localStorage.getItem(preference),
    );
  } catch {
    return "en";
  }
}

export const language = loadPreference();
export const locale = language === "ru" ? "ru-RU" : "en-US";
export function tr(english: string): string {
  return language === "ru" && Object.hasOwn(russian, english)
    ? russian[english]
    : english;
}

if (typeof document !== "undefined") {
  document.documentElement.lang = language;
  document.title = tr("Wave · Options terminal");
}

// Reload so module-level menu labels, chart instances and workers agree on one language.
export function setLanguage(value: string) {
  const next = supportedLanguage(value);
  if (next === language) return;
  try {
    localStorage.setItem(preference, next);
  } catch {
    alert(tr("Use your browser settings to enable local storage."));
    return;
  }
  window.location.reload();
}

// Keep layout keys from pre-localization versions intact.
export const isMain = (id: string) => id === "Main" || id === russian.Main;
export function workspaceLabel(id: string) {
  if (isMain(id)) return tr("Main");
  if (id === "Analysis" || id === russian.Analysis) return tr("Analysis");
  return id;
}

const statuses: Record<string, string> = {
  queued: "Queued",
  running: "Running",
  scheduled: "Scheduled",
  failed: "Failed",
  cancelled: "Canceled",
  done: "Completed",
  removed: "Deleted",
  no_data: "No data for this period",
};
export const jobState = (state: string) => tr(statuses[state] ?? state);

// Older job records can still contain messages in Russian.
const legacy = new Map(
  Object.entries(russian).map(([english, value]) => [value, english]),
);
export function message(value: unknown): string {
  if (typeof value !== "string" || !value) return "";
  const text = legacy.get(value) ?? value;
  for (const key of [
    "Schwab OAuth HTTP {r.status_code}. Check the keys and Callback URL, then sign in again.",
    "Schwab HTTP {r.status_code}. Check Market Data Production and the access expiration date.",
    "{symbol} is not in the demo dataset. Choose a symbol from the demo list.",
  ]) {
    const token = key.includes("{symbol}") ? "{symbol}" : "{r.status_code}";
    for (const template of [key, russian[key]]) {
      const [before, after] = template.split(token);
      if (text.startsWith(before) && text.endsWith(after)) {
        const part = text.slice(
          before.length,
          after ? -after.length : undefined,
        );
        return tr(key).replace(token, () => part);
      }
    }
  }
  return tr(text);
}
