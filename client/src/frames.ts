export const ranges: Record<string, number> = {
  t: 100000,
  s: 59,
  m: 59,
  h: 24,
  d: 365,
  w: 52,
  M: 12,
  y: 10,
};
export const units: Record<string, string> = {
  t: "Сделки",
  s: "Секунды",
  m: "Минуты",
  h: "Часы",
  d: "Дни",
  w: "Недели",
  M: "Месяцы",
  y: "Годы",
};
const suffix: Record<string, string> = {
  t: "тиков",
  s: "сек",
  m: "мин",
  h: "ч",
  d: "дн.",
  w: "нед.",
  M: "мес.",
  y: "г.",
};
const special: Record<string, string> = {
  "1t": "Тики",
  "1d": "1 день",
  "1w": "1 неделя",
  "1M": "1 месяц",
  "3M": "Квартал",
  "6M": "Полгода",
  "1y": "1 год",
};
export const labelFrame = (f: string) =>
  special[f] || f.slice(0, -1) + " " + suffix[f.slice(-1)];
export const fast = (f: string) => /[ts]$/.test(f);
export const intraday = (f: string) => /[tsmh]$/.test(f);
export const batch = 150;
export function windowParams(
  count: number,
  offset = 0,
): Record<string, string> {
  return { limit: String(count), tail: "true", offset: String(offset) };
}
export function frameTime(t: string, f: string) {
  return t.slice(11, f.endsWith("t") ? 29 : f.endsWith("s") ? 19 : 16);
}
export function hint(f: string, src: string) {
  const u = f.slice(-1);
  if (f === "1t")
    return "Один тик — одна сделка. На графике сделки идут по порядку, в ленте указано точное время UTC.";
  if (u === "t")
    return (
      "Свеча из " +
      f.slice(0, -1) +
      " сделок. Отсчёт начинается заново каждый день по Нью-Йорку. Неполная группа пропускается."
    );
  if (u === "s")
    return "Секундные свечи строятся из отдельных сделок. Интервалы без сделок пропускаются.";
  if (f === "1d") return "Дневные свечи. Даты задаются по Нью-Йорку.";
  if (!intraday(f))
    return "Сервер группирует дневные свечи по календарю Нью-Йорка. На краях выбранного периода группы могут быть неполными.";
  if (
    f === "1m" ||
    (u === "m" &&
      (src === "alpaca" ||
        (src === "schwab" && ["5m", "10m", "15m", "30m"].includes(f))))
  )
    return (
      "Сначала проверим локальную историю. Для недостающих дат запросим " +
      labelFrame(f) +
      ". Даты задаются по Нью-Йорку."
    );
  return "Сервер собирает свечи из совместимых меньших интервалов. Отсчёт основной сессии начинается в 09:30 по Нью-Йорку.";
}
