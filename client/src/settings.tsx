import {
  PlugZap,
  Palette,
  PanelsTopLeft,
  Calculator,
  Wallet,
  Info,
  X,
  ChevronRight,
  ArrowLeft,
  CandlestickChart,
  LineChart,
  Database,
  FlaskConical,
} from "lucide-react";
import { Panel, useAPI, useDesk, set, notify, Num } from "./core";
import { version } from "./version";
import { SchwabSettings } from "./schwab";
import { AlpacaSettings } from "./alpaca";

const sections = [
  ["providers", "Поставщики данных", PlugZap],
  ["appearance", "Внешний вид", Palette],
  ["spaces", "Рабочие пространства", PanelsTopLeft],
  ["model", "Расчёт опционов", Calculator],
  ["paper", "Учебный портфель", Wallet],
  ["about", "О терминале", Info],
] as const;
const connections = [
  [
    "schwab",
    "Charles Schwab",
    "Свечи от 1 минуты, цепочки опционов",
    CandlestickChart,
  ],
  ["alpaca", "Alpaca IEX", "Тики и свечи акций и ETF", LineChart],
] as const;
const training = [
  ["sim", "Тренажёр", "Синтетические цены в браузере", FlaskConical],
  [
    "demo",
    "Демо сервера",
    "Учебные свечи и цепочки опционов на сервере",
    Database,
  ],
] as const;
function Providers() {
  const p = useAPI("/v1/providers", 10000),
    d = useDesk();
  return (
    <div className="stack">
      <section className="panel source-list">
        <h3>Поставщики данных</h3>
        {connections.map(([id, name, info, Icon]) => {
          const active = !p.isError && !!p.data?.[id]?.credentials_present;
          return (
            <a className="source-item" href={"#settings/" + id} key={id}>
              <span className="source-mark">
                <Icon size={21} />
              </span>
              <div>
                <strong>{name}</strong>
                <small>{info}</small>
              </div>
              <span className={"source-state" + (active ? " gain" : "")}>
                {p.isError
                  ? "Нет связи"
                  : p.isLoading
                    ? "Проверка…"
                    : active
                      ? "Доступ настроен"
                      : "Не подключено"}
              </span>
              <span className="source-action">
                Настроить <ChevronRight size={15} />
              </span>
            </a>
          );
        })}
      </section>
      <section className="panel source-list">
        <h3>
          Учебные источники <small>Без ключей API</small>
        </h3>
        {training.map(([id, name, info, Icon]) => (
          <div className="source-item" key={id}>
            <span className="source-mark">
              <Icon size={20} />
            </span>
            <div>
              <strong>{name}</strong>
              <small>{info}</small>
            </div>
            <span className="source-state">
              {id === "demo" && p.isError
                ? "Нет связи"
                : d.source === id
                  ? "Выбран"
                  : ""}
            </span>
            <a
              className="btn"
              href={id === "sim" ? "#market" : "#data"}
              onClick={() => set({ source: id, frame: "1d" })}
            >
              {id === "sim" ? "Открыть рынок" : "К загрузке"}
            </a>
          </div>
        ))}
      </section>
    </div>
  );
}
export function Preferences() {
  const d = useDesk(),
    sub = location.hash.split("/")[1],
    provider = sub === "schwab" || sub === "alpaca";
  const active = sections.find(([k]) => sub === k)?.[0] ?? "providers";
  return (
    <div className="settings-shell">
      <nav className="panel settings-nav" aria-label="Разделы настроек">
        {sections.map(([key, name, Icon]) => (
          <a
            key={key}
            href={"#settings/" + key}
            aria-current={active === key ? "page" : undefined}
          >
            <Icon size={17} />
            {name}
          </a>
        ))}
      </nav>
      <div className="settings-body">
        {provider ? (
          <div className="stack">
            <a className="source-back" href="#settings/providers">
              <ArrowLeft size={16} />
              Все поставщики
            </a>
            {sub === "schwab" ? <SchwabSettings /> : <AlpacaSettings />}
          </div>
        ) : active === "providers" ? (
          <Providers />
        ) : active === "appearance" ? (
          <Panel title="Внешний вид">
            <div className="padded form">
              <label>
                Тема
                <select
                  value={+d.dark}
                  onChange={(e) => set({ dark: !!+e.target.value })}
                >
                  <option value="0">Светлая</option>
                  <option value="1">Тёмная</option>
                </select>
              </label>
              <label>
                Плотность таблиц
                <select
                  value={+d.compact}
                  onChange={(e) => set({ compact: !!+e.target.value })}
                >
                  <option value="0">Обычная</option>
                  <option value="1">Компактная</option>
                </select>
              </label>
              <button
                onClick={() => {
                  if (
                    confirm(
                      "Сбросить раскладку панелей во всех рабочих пространствах?",
                    )
                  ) {
                    set({ orders: {}, widths: {} });
                    notify("Раскладка сброшена");
                  }
                }}
              >
                Сбросить раскладку
              </button>
            </div>
            <p>
              Чтобы поменять панели местами, перетащите точечный маркер
              заголовка. Ширину меняет вертикальный разделитель. Настройки
              сохраняются в этом браузере.
            </p>
          </Panel>
        ) : active === "spaces" ? (
          <Panel title="Рабочие пространства">
            <div className="padded">
              <form
                className="bar"
                onSubmit={(e) => {
                  e.preventDefault();
                  const s = String(
                    new FormData(e.currentTarget).get("name"),
                  ).trim();
                  if (s && !d.spaces.includes(s)) {
                    set({ spaces: [...d.spaces, s], workspace: s });
                    e.currentTarget.reset();
                  }
                }}
              >
                <input
                  required
                  name="name"
                  placeholder="Название"
                  maxLength={24}
                />
                <button className="primary">Создать</button>
              </form>
            </div>
            {d.spaces.map((s) => (
              <div className="row" key={s}>
                <button onClick={() => set({ workspace: s })}>
                  {s === d.workspace ? "✓ " : ""}
                  {s}
                </button>
                {s !== "Основное" && (
                  <button
                    title="Убрать"
                    onClick={() =>
                      set({
                        spaces: d.spaces.filter((x) => x !== s),
                        workspace: s === d.workspace ? "Основное" : d.workspace,
                      })
                    }
                  >
                    <X />
                  </button>
                )}
              </div>
            ))}
          </Panel>
        ) : active === "model" ? (
          <Panel title="Расчёт опционов">
            <div className="form padded">
              <Num
                label="Ставка, %"
                step={0.01}
                value={d.rate}
                min={-10}
                max={50}
                update={(rate) => set({ rate })}
              />
              <Num
                label="Дивиденды, %"
                step={0.01}
                value={d.div}
                min={0}
                max={50}
                update={(div) => set({ div })}
              />
              <Num
                label="Вход, $ / контракт"
                value={d.fee}
                step={0.01}
                min={0}
                max={100}
                update={(fee) => set({ fee })}
              />
            </div>
            <p>
              Общие параметры конструктора стратегий. Комиссия учитывается при
              входе в позицию.
            </p>
          </Panel>
        ) : active === "paper" ? (
          <Panel title="Учебный портфель">
            <div className="form padded">
              <Num
                label="Стартовый капитал, $"
                value={d.capital}
                min={1}
                update={(capital) => set({ capital })}
              />
              <Num
                label="Лимит на позицию, $"
                value={d.limit}
                min={1}
                update={(limit) => set({ limit })}
              />
            </div>
            <p>
              Эти же значения используются в разделе «Портфель». Изменения
              сохраняются в этом браузере.
            </p>
          </Panel>
        ) : (
          <Panel title="О терминале">
            <p>Wave {version} · Linux · Локальный клиент</p>
            <p>
              Анализ рынка, расчёт опционных стратегий и учебные сделки.
              Терминал не отправляет заявки брокерам.
            </p>
          </Panel>
        )}
      </div>
    </div>
  );
}
