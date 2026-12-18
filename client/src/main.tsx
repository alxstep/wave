import { tr, locale, workspaceLabel, jobState } from "./i18n.ts";
import { labelFrame } from "./frames";
import { Preferences } from "./settings";
import { SchwabNotice } from "./schwab";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  Activity,
  Settings,
  Sun,
  Moon,
  PanelsTopLeft,
  Search,
  X,
  Server,
  RefreshCw,
  ChevronDown,
} from "lucide-react";
import {
  Grid,
  Metric,
  Panel,
  client,
  date,
  empty,
  fmt,
  set,
  sources,
  ticker,
  useAPI,
  useDesk,
  useFeed,
} from "./core";
import { pages } from "./modules";
import { version } from "./version";
import "@fontsource-variable/inter/index.css";
import "@fontsource/jetbrains-mono/latin-500.css";
import "./style.css";
function Status() {
  const h = useAPI("/health", 4000),
    p = useAPI("/v1/providers", 15000),
    j = useAPI("/v1/jobs", 5000);
  return (
    <Grid
      id="server"
      cards={{
        health: (
          <Panel
            title={tr("Wave server")}
            tools={
              <button onClick={() => client.invalidateQueries()}>
                <RefreshCw /> {tr("Refresh")}{" "}
              </button>
            }
          >
            <div className="metrics">
              <Metric
                label={tr("Regime")}
                value={
                  h.isError
                    ? tr("Offline")
                    : h.data?.worker_ready
                      ? tr("Ready")
                      : tr("Waiting")
                }
                cls={h.data?.worker_ready && !h.isError ? "gain" : ""}
              />
              <Metric label={tr("Batches")} value={fmt(h.data?.batches, 0)} />
              <Metric
                label={tr("Records")}
                value={fmt(h.data?.stored_rows, 0)}
              />
            </div>
            <p>API · 127.0.0.1:8765</p>
            {h.isError && (
              <p>
                {tr(
                  "Start the Linux server on this machine. The client will reconnect automatically.",
                )}{" "}
              </p>
            )}
          </Panel>
        ),
        providers: (
          <Panel title={tr("Sources")}>
            {Object.entries(sources)
              .filter(([k]) => k !== "sim")
              .map(([k, v]) => (
                <div key={k} className="row">
                  <a href={"#settings/" + (k === "demo" ? "providers" : k)}>
                    <b>{v}</b>
                  </a>
                  <span>
                    {!p.data
                      ? "—"
                      : k === "demo"
                        ? tr("Synthetic")
                        : p.data[k]?.credentials_present
                          ? tr("Key configured")
                          : tr("No key")}
                  </span>
                </div>
              ))}
          </Panel>
        ),
        jobs: (
          <Panel title={tr("Recent jobs")}>
            {j.data?.length ? (
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      <th>{tr("Symbol")}</th>
                      <th>{tr("Source")}</th>
                      <th>{tr("Date")}</th>
                      <th>{tr("Status")}</th>
                      <th>{tr("Rows")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {j.data.slice(0, 8).map((job: any) => (
                      <tr key={job.id}>
                        <td>{job.request.symbol}</td>
                        <td>{job.request.source}</td>
                        <td>{date(job.updated)}</td>
                        <td>{jobState(job.state)}</td>
                        <td>{job.added}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              empty(tr("No jobs available"))
            )}
          </Panel>
        ),
      }}
    />
  );
}
import { QuickLoad } from "./overview";
function Clock() {
  const [clock, time] = useState(new Date());
  useEffect(() => {
    const id = setInterval(() => time(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <time>
      {clock.toLocaleTimeString(locale, { timeZone: "America/New_York" })} ET
    </time>
  );
}
function App() {
  const d = useDesk(),
    health = useAPI("/health", 5000),
    online = !!health.data && !health.isError,
    feed = useFeed(online);
  const [route, goto] = useState(location.hash.slice(1)),
    [note, show] = useState(""),
    [search, input] = useState("");
  const nav: typeof pages = [
    ...pages,
    ["server", tr("Server"), Server, Status],
    ["settings", tr("Settings"), Settings, Preferences],
  ];
  const [page, label, , View] =
    nav.find(([k]) => k === route.split("/")[0]) ?? nav[0];
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route]);
  useEffect(() => {
    let timer = 0;
    const hash = () => goto(location.hash.slice(1)),
      toast = (e: Event) => {
        show((e as CustomEvent).detail);
        clearTimeout(timer);
        timer = window.setTimeout(() => show(""), 4800);
      };
    window.addEventListener("hashchange", hash);
    window.addEventListener("note", toast);

    return () => {
      window.removeEventListener("hashchange", hash);
      window.removeEventListener("note", toast);
    };
  }, []);
  return (
    <div
      className={
        "app " + (d.dark ? "dark " : "") + (d.compact ? "compact" : "")
      }
    >
      <header>
        <div className="logo">
          <svg width="34" height="34" viewBox="0 0 36 36">
            <rect x="0" y="0" width="36" height="36" rx="10" fill="#6255ee" />
            <path
              d="M5 11L11 25L18 11L25 25L31 11"
              stroke="white"
              fill="none"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          Wave
        </div>
        <div className="desk">
          <PanelsTopLeft size={17} />
          <select
            aria-label={tr("Workspace")}
            value={d.workspace}
            onChange={(e) => set({ workspace: e.target.value })}
          >
            {d.spaces.map((s) => (
              <option key={s} value={s}>
                {workspaceLabel(s)}
              </option>
            ))}
          </select>
        </div>
        {pages.length > 0 && (
          <form
            className="search"
            onSubmit={(e) => {
              e.preventDefault();
              ticker(search);
              input("");
            }}
          >
            <Search size={16} />
            <input
              aria-label={tr("Search symbols")}
              value={search}
              placeholder={tr("Symbol · ") + d.symbol}
              onChange={(e) => input(e.target.value)}
              maxLength={24}
            />
          </form>
        )}
        <div className="right" />
        <a className="connection" href="#server">
          <i className={online ? "on" : ""} />
          {online ? tr("Server connected") : tr("Offline")}
        </a>
        {pages.length > 0 && (
          <select
            className="source"
            aria-label={tr("Source")}
            value={d.source}
            onChange={(e) => set({ source: e.target.value, frame: "1d" })}
          >
            {Object.entries(sources).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        )}
        <button
          className="icon"
          title={tr("Switch theme")}
          onClick={() => set({ dark: !d.dark })}
        >
          {d.dark ? <Sun /> : <Moon />}
        </button>
        <a className="icon" href="#settings" title={tr("Settings")}>
          <Settings size={18} />
        </a>
      </header>
      <aside>
        {nav
          .filter(([k]) => k !== "settings")
          .map(([k, v, I]) => (
            <a key={k} className={k === page ? "active" : ""} href={"#" + k}>
              <I size={20} strokeWidth={1.8} />
              {v}
            </a>
          ))}
        <small>v{version}</small>
      </aside>
      <main key={page}>
        <div className="heading">
          <h2>{page === "vol" ? tr("Volatility") : label}</h2>
          <span>
            {pages.length > 0 && page !== "settings" && page !== "server"
              ? d.source === "sim"
                ? tr("Local simulation · Synthetic data")
                : d.source === "demo"
                  ? tr("Server demo · Synthetic data")
                  : sources[d.source] + tr(" · Stored data")
              : ""}
          </span>
          <div className="right" />
          {online && page === "market" && <QuickLoad />}
          <Clock />
        </div>
        {[
          "strategy",
          "scan",
          "vol",
          "paper",
          "research",
          "robot",
          "flows",
          "overview",
        ].includes(page) && (
          <div className="statusline">
            <strong>{d.symbol}</strong> · {d.start} — {d.end} ·{" "}
            {labelFrame(d.frame)} <a href="#data">{tr("Change date range")}</a>
          </div>
        )}
        {d.source === "schwab" && ["market", "data"].includes(page) && (
          <div style={{ marginBottom: 12 }}>
            <SchwabNotice />
          </div>
        )}
        {d.source === "alpaca" && ["market", "data"].includes(page) && (
          <AlpacaNotice />
        )}
        <View />
      </main>
      <footer>
        <Activity size={13} /> WebSocket{" "}
        {feed ? tr("connected") : tr("disconnected")} <span>·</span>{" "}
        {health.data?.worker_ready && online
          ? tr("Worker ready")
          : tr("Worker unavailable")}{" "}
        <div className="right" />
        Wave {version} {tr("· Paper trading only")}{" "}
      </footer>
      {note && (
        <button className="toast" onClick={() => show("")}>
          {note}
          <X />
        </button>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <App />
  </QueryClientProvider>,
);

function AlpacaNotice() {
  const p = useAPI("/v1/providers", 10000);
  return (
    <div className="panel row provider-notice">
      <strong>
        Alpaca IEX ·{" "}
        {p.isError
          ? tr("Offline")
          : p.isLoading
            ? tr("Checking…")
            : p.data?.alpaca?.credentials_present
              ? tr("Keys configured")
              : tr("Connection required")}
      </strong>
      <a href="#settings/alpaca" className="btn">
        {tr("Configure Alpaca")}{" "}
      </a>
    </div>
  );
}
