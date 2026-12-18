import { tr, language, setLanguage, workspaceLabel, isMain } from "./i18n.ts";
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
  ["providers", tr("Data providers"), PlugZap],
  ["appearance", tr("Interface"), Palette],
  ["spaces", tr("Workspaces"), PanelsTopLeft],
  ["model", tr("Option pricing"), Calculator],
  ["paper", tr("Paper portfolio"), Wallet],
  ["about", tr("About Wave"), Info],
] as const;
const connections = [
  [
    "schwab",
    "Charles Schwab",
    tr("Bars from one minute and option chains"),
    CandlestickChart,
  ],
  ["alpaca", "Alpaca IEX", tr("Stock and ETF ticks and bars"), LineChart],
] as const;
const training = [
  ["sim", tr("Simulator"), tr("Synthetic prices in the browser"), FlaskConical],
  [
    "demo",
    tr("Server demo"),
    tr("Simulated bars and option chains on the server"),
    Database,
  ],
] as const;
function Providers() {
  const p = useAPI("/v1/providers", 10000),
    d = useDesk();
  return (
    <div className="stack">
      <section className="panel source-list">
        <h3>{tr("Data providers")}</h3>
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
                  ? tr("Offline")
                  : p.isLoading
                    ? tr("Checking…")
                    : active
                      ? tr("Configured")
                      : tr("Not connected")}
              </span>
              <span className="source-action">
                {tr("Configure")} <ChevronRight size={15} />
              </span>
            </a>
          );
        })}
      </section>
      <section className="panel source-list">
        <h3>
          {tr("Practice sources")} <small>{tr("No API keys required")}</small>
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
                ? tr("Offline")
                : d.source === id
                  ? tr("Selected")
                  : ""}
            </span>
            <a
              className="btn"
              href={id === "sim" ? "#market" : "#data"}
              onClick={() => set({ source: id, frame: "1d" })}
            >
              {id === "sim" ? tr("Open Market") : tr("Go to downloads")}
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
      <nav className="panel settings-nav" aria-label={tr("Settings sections")}>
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
              {tr("All providers")}{" "}
            </a>
            {sub === "schwab" ? <SchwabSettings /> : <AlpacaSettings />}
          </div>
        ) : active === "providers" ? (
          <Providers />
        ) : active === "appearance" ? (
          <Panel title={tr("Interface")}>
            <div className="padded form">
              <label>
                {tr("Language")}
                <select
                  id="wave-language"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  aria-describedby="language-note"
                >
                  <option value="en" lang="en">
                    English
                  </option>
                  <option value="ru" lang="ru">
                    {tr("Russian")}
                  </option>
                </select>
              </label>
              <label>
                {tr("Theme")}{" "}
                <select
                  value={+d.dark}
                  onChange={(e) => set({ dark: !!+e.target.value })}
                >
                  <option value="0">{tr("Light")}</option>
                  <option value="1">{tr("Dark")}</option>
                </select>
              </label>
              <label>
                {tr("Table density")}{" "}
                <select
                  value={+d.compact}
                  onChange={(e) => set({ compact: !!+e.target.value })}
                >
                  <option value="0">{tr("Standard")}</option>
                  <option value="1">{tr("Compact")}</option>
                </select>
              </label>
              <button
                onClick={() => {
                  if (confirm(tr("Reset panel layouts in all workspaces?"))) {
                    set({ orders: {}, widths: {} });
                    notify(tr("Layout reset"));
                  }
                }}
              >
                {tr("Reset layout")}{" "}
              </button>
            </div>
            <p id="language-note">
              {tr("Changing the language automatically reloads this page.")}
            </p>
            <p>
              {tr(
                "Drag the dotted handle in the header to move a panel. Drag the vertical divider to resize it. Your settings are saved in this browser.",
              )}{" "}
            </p>
          </Panel>
        ) : active === "spaces" ? (
          <Panel title={tr("Workspaces")}>
            <div className="padded">
              <form
                className="bar"
                onSubmit={(e) => {
                  e.preventDefault();
                  const s = String(
                    new FormData(e.currentTarget).get("name"),
                  ).trim();
                  if (
                    s &&
                    !d.spaces.some(
                      (id) => workspaceLabel(id) === workspaceLabel(s),
                    )
                  ) {
                    set({ spaces: [...d.spaces, s], workspace: s });
                    e.currentTarget.reset();
                  }
                }}
              >
                <input
                  required
                  name="name"
                  placeholder={tr("Name")}
                  maxLength={24}
                />
                <button className="primary">{tr("Create")}</button>
              </form>
            </div>
            {d.spaces.map((s) => (
              <div className="row" key={s}>
                <button onClick={() => set({ workspace: s })}>
                  {s === d.workspace ? "✓ " : ""}
                  {workspaceLabel(s)}
                </button>
                {!isMain(s) && (
                  <button
                    title={tr("Remove")}
                    onClick={() =>
                      set({
                        spaces: d.spaces.filter((x) => x !== s),
                        workspace:
                          s === d.workspace
                            ? (d.spaces.find(isMain) ?? "Main")
                            : d.workspace,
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
          <Panel title={tr("Option pricing")}>
            <div className="form padded">
              <Num
                label={tr("Interest rate, %")}
                step={0.01}
                value={d.rate}
                min={-10}
                max={50}
                update={(rate) => set({ rate })}
              />
              <Num
                label={tr("Dividend yield, %")}
                step={0.01}
                value={d.div}
                min={0}
                max={50}
                update={(div) => set({ div })}
              />
              <Num
                label={tr("Entry fee, $ / contract")}
                value={d.fee}
                step={0.01}
                min={0}
                max={100}
                update={(fee) => set({ fee })}
              />
            </div>
            <p>
              {tr(
                "Shared strategy builder settings. The fee applies when you open a position.",
              )}{" "}
            </p>
          </Panel>
        ) : active === "paper" ? (
          <Panel title={tr("Paper portfolio")}>
            <div className="form padded">
              <Num
                label={tr("Starting capital, $")}
                value={d.capital}
                min={1}
                update={(capital) => set({ capital })}
              />
              <Num
                label={tr("Position limit, $")}
                value={d.limit}
                min={1}
                update={(limit) => set({ limit })}
              />
            </div>
            <p>
              {tr(
                "Portfolio uses these values too. Changes are saved in this browser.",
              )}{" "}
            </p>
          </Panel>
        ) : (
          <Panel title={tr("About Wave")}>
            <p>
              Wave {version} {tr("· Linux · Local client")}
            </p>
            <p>
              {tr(
                "Analyze markets, model option strategies and practice trading. Wave never sends orders to brokers.",
              )}{" "}
            </p>
          </Panel>
        )}
      </div>
    </div>
  );
}
