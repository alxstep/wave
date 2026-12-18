import { tr, locale, message } from "./i18n.ts";
import { useState, useEffect, type FormEvent } from "react";
import {
  ArrowUpRight,
  CircleCheck,
  Copy,
  KeyRound,
  LockKeyhole,
  ShieldCheck,
  PlugZap,
  RefreshCw,
} from "lucide-react";
import { client, day, notify, set, useAPI } from "./core";

const portal = "https://developer.schwab.com/products/trader-api--individual";
const callback = "https://127.0.0.1:8182";
type Action =
  | "begin"
  | "complete"
  | "test"
  | "token"
  | "disconnect"
  | "cancel"
  | "lock"
  | "unlock";
type Connection = {
  connected: boolean;
  mode: string;
  saved: boolean;
  locked: boolean;
  old_profile?: boolean;
  reconnect: boolean;
  expires?: number;
  refreshable: boolean;
  verified?: { at: number; count: number };
  environment: boolean;
};
const local = (t: number) => new Date(t * 1000).toLocaleString(locale);
export function SchwabSettings() {
  const status = useAPI("/v1/schwab", 15000);
  const s: Connection | undefined = status.data;
  const [url, link] = useState(""),
    [method, select] = useState("oauth"),
    [remember, toggle] = useState(false);
  const [busy, pending] = useState(""),
    [error, fail] = useState(""),
    [cb, change] = useState(callback);
  useEffect(() => {
    if (!url) return;
    const t = setTimeout(() => {
      link("");
      fail(tr("Link expired. Start the connection process again."));
    }, 600000);
    return () => clearTimeout(t);
  }, [url]);
  async function act(action: Action, params: object = {}) {
    if (busy) return;
    if (
      action === "disconnect" &&
      !confirm(
        tr(
          "Remove the connection from Wave? Saved quotes will remain. You can revoke access on the Schwab website.",
        ),
      )
    )
      return;
    pending(action);
    fail("");
    try {
      const r = await fetch("/v1/schwab/" + action, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Volna-UI": "1" },
        cache: "no-store",
        body: JSON.stringify(params),
        signal: AbortSignal.timeout(44000),
      });
      const result = await r.json();
      if (!r.ok) throw Error(message(result.detail) || tr("Request rejected"));
      if (action === "begin") {
        const target = new URL(result.url);
        if (
          target.origin !== "https://api.schwabapi.com" ||
          target.pathname !== "/v1/oauth/authorize"
        )
          throw Error(tr("Unknown authorization URL"));
        link(target.href);
      } else {
        link("");
        client.setQueryData(["/v1/schwab"], result);
        if (["complete", "unlock", "token"].includes(action))
          set({ source: "schwab", frame: "1d" });
        if (action === "disconnect") {
          select("oauth");
          toggle(false);
        }
      }
    } catch (e) {
      fail(e instanceof Error ? e.message : tr("Server communication error"));
    } finally {
      pending("");
      void status.refetch();
      void client.invalidateQueries({ queryKey: ["/v1/providers"] });
    }
  }
  function submit(action: Action) {
    return (ev: FormEvent<HTMLFormElement>) => {
      ev.preventDefault();
      const form = ev.currentTarget,
        values = Object.fromEntries(new FormData(form));
      const packet =
        action === "begin"
          ? { ...values, callback: cb, remember }
          : action === "unlock"
            ? { ...values, migrate: true }
            : values;
      for (const element of form.querySelectorAll("input[type=password]"))
        (element as HTMLInputElement).value = "";
      void act(action, packet);
    };
  }
  const state = !s
    ? tr("No connection")
    : s.locked
      ? tr("Profile locked")
      : s.reconnect
        ? tr("Sign in again")
        : s.verified
          ? tr("Access verified")
          : s.connected
            ? tr("Connected · unverified")
            : tr("Not connected");
  return (
    <section className="panel broker wide" aria-label="Charles Schwab">
      <div className="broker-head">
        <div className="mark">
          <PlugZap size={22} />
        </div>
        <div>
          <h3>Charles Schwab</h3>
          <small>Trader API · Market Data</small>
        </div>
        <div className="right" />
        <span className={"badge " + (s?.verified ? "gain" : "")}>
          <i className={s?.verified ? "on" : ""} />
          {state}
        </span>
      </div>
      {status.isError || !s ? (
        <div className="padded">
          <strong>
            {status.isLoading
              ? tr("Checking server…")
              : tr(
                  "Start the Wave server included with this release to connect.",
                )}
          </strong>{" "}
          <button onClick={() => status.refetch()}>{tr("Retry")}</button>
        </div>
      ) : (
        <div className="broker-grid">
          <div>
            {url ? (
              <div className="stack">
                <strong>{tr("Authorize access")}</strong>
                <a
                  className="btn primary"
                  target="_blank"
                  rel="noreferrer noopener"
                  href={url}
                >
                  {tr("Sign in at Schwab")} <ArrowUpRight />
                </a>
                <p>
                  {tr(
                    "Approve market data access and wait for the redirect to 127.0.0.1. If the browser reports a refused connection, copy the entire URL from the address bar and paste it below immediately.",
                  )}{" "}
                </p>
                <form
                  key="callback"
                  autoComplete="off"
                  className="stack"
                  onSubmit={submit("complete")}
                >
                  <label>
                    {tr("Redirect URL after approval")}{" "}
                    <input
                      name="redirect"
                      type="password"
                      autoComplete="off"
                      required
                      placeholder="https://127.0.0.1:8182/?code=…&state=…"
                    />
                  </label>
                  <div className="bar">
                    <button type="submit" disabled={!!busy} className="primary">
                      {tr("Finish connecting")}{" "}
                    </button>
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => act("cancel")}
                    >
                      {tr("Cancel job")}{" "}
                    </button>
                  </div>
                </form>
              </div>
            ) : s.locked && !s.old_profile ? (
              <div className="stack">
                <strong>{tr("Profile key unavailable")}</strong>
                <p>
                  {tr(
                    "Restore profiles.key and restart the server, or delete the profile and reconnect.",
                  )}{" "}
                </p>
                <button onClick={() => act("disconnect")}>
                  {tr("Delete profile")}{" "}
                </button>
              </div>
            ) : s.locked ? (
              <form
                className="stack"
                key="unlock"
                autoComplete="off"
                onSubmit={submit("unlock")}
              >
                <strong>{tr("Migrate previous profile")}</strong>
                <label>
                  {tr("Previous Volna passphrase for one-time migration")}{" "}
                  <input
                    type="password"
                    name="password"
                    autoComplete="off"
                    minLength={12}
                    required
                  />
                </label>
                <div className="bar">
                  <button disabled={!!busy} className="primary">
                    <LockKeyhole /> {tr("Unlock")}{" "}
                  </button>
                  <button
                    type="button"
                    className="danger"
                    disabled={!!busy}
                    onClick={() => act("disconnect")}
                  >
                    {tr("Delete profile")}{" "}
                  </button>
                </div>
              </form>
            ) : s.connected || s.reconnect ? (
              <div className="stack">
                <strong>
                  {s.mode === "oauth"
                    ? "OAuth 2.0"
                    : s.mode === "environment"
                      ? tr("Environment token")
                      : tr("Temporary token")}
                </strong>
                <p>
                  {s.saved
                    ? tr("Profile encrypted on the server. ")
                    : tr("Current server session only. ")}
                  {s.refreshable
                    ? tr(
                        "The token will refresh on the next request if it is near expiration.",
                      )
                    : tr("Manual refresh required.")}
                </p>
                {s.expires && (
                  <small>
                    {tr("Access token expires")} {local(s.expires)}
                  </small>
                )}
                {s.verified && (
                  <div className="verified">
                    <CircleCheck size={18} /> {tr("SPY · Daily bars received")}{" "}
                    {s.verified.count} · {local(s.verified.at)}
                  </div>
                )}
                <div className="bar">
                  {s.connected && (
                    <button
                      className="primary"
                      disabled={!!busy}
                      onClick={() => act("test")}
                    >
                      <RefreshCw /> {tr("Verify access")}{" "}
                    </button>
                  )}
                  {s.connected && (
                    <button
                      onClick={() => {
                        set({
                          source: "schwab",
                          frame: "1d",
                          symbol: "SPY",
                          start: day(-35),
                          end: day(-1),
                        });
                        location.hash = "data";
                      }}
                    >
                      {tr("Load SPY data")}{" "}
                    </button>
                  )}
                  {s.mode === "oauth" && (
                    <button
                      disabled={!!busy}
                      onClick={() => act("begin", { reuse: true })}
                    >
                      {tr("Reconnect")}{" "}
                    </button>
                  )}
                  <button
                    className="danger"
                    disabled={!!busy}
                    onClick={() => act("disconnect")}
                  >
                    {tr("Disconnect")}{" "}
                  </button>
                </div>
                {s.environment && (
                  <small>
                    {tr(
                      "The server environment contains an older token. It may be used again after a restart.",
                    )}{" "}
                  </small>
                )}
              </div>
            ) : (
              <>
                <div className="bar modes">
                  <button
                    className={method === "oauth" ? "selected" : ""}
                    onClick={() => {
                      select("oauth");
                      fail("");
                    }}
                  >
                    OAuth 2.0
                  </button>
                  <button
                    className={method === "token" ? "selected" : ""}
                    onClick={() => {
                      select("token");
                      fail("");
                    }}
                  >
                    {tr("Existing token")}{" "}
                  </button>
                </div>
                {method === "oauth" ? (
                  <form
                    key="keys"
                    autoComplete="off"
                    className="stack"
                    onSubmit={submit("begin")}
                  >
                    <div className="form">
                      <label>
                        App Key · Client ID
                        <input
                          name="key"
                          type="password"
                          required
                          maxLength={1024}
                          autoComplete="off"
                          placeholder={tr("From App Details")}
                        />
                      </label>
                      <label>
                        App Secret · Client Secret
                        <input
                          name="secret"
                          type="password"
                          autoComplete="new-password"
                          required
                          maxLength={1024}
                          placeholder={tr("From App Details")}
                        />
                      </label>
                    </div>
                    <label>
                      Callback URL
                      <div className="bar">
                        <input
                          style={{ flex: 1 }}
                          type="url"
                          required
                          value={cb}
                          onChange={(e) => change(e.target.value)}
                          autoComplete="off"
                        />
                        <button
                          type="button"
                          title={tr("Copy URL")}
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(cb);
                              notify(tr("URL copied"));
                            } catch {
                              notify(tr("Select and copy the URL manually"));
                            }
                          }}
                        >
                          <Copy />
                        </button>
                      </div>
                    </label>
                    <label className="remember">
                      <input
                        type="checkbox"
                        checked={remember}
                        onChange={(e) => toggle(e.target.checked)}
                      />{" "}
                      {tr("Save encrypted profile on the server")}{" "}
                    </label>
                    {remember && (
                      <small>
                        {tr(
                          "The profile will unlock automatically for the current Linux user.",
                        )}{" "}
                      </small>
                    )}
                    <div className="bar">
                      <button className="primary" disabled={!!busy}>
                        <KeyRound /> {tr("Start connection")}{" "}
                      </button>
                      <small>{tr("Step 1 of 2")}</small>
                    </div>
                  </form>
                ) : (
                  <form
                    key="token"
                    autoComplete="off"
                    className="stack"
                    onSubmit={submit("token")}
                  >
                    <label>
                      Access token
                      <input
                        type="password"
                        name="token"
                        required
                        autoComplete="off"
                        placeholder={tr("Token only, without Bearer")}
                      />
                    </label>
                    <p>
                      {tr(
                        "Temporary access until the token expires or the server stops. Use OAuth 2.0 for automatic refresh.",
                      )}{" "}
                    </p>
                    <button className="primary" disabled={!!busy}>
                      {tr("Apply token")}{" "}
                    </button>
                  </form>
                )}
              </>
            )}
            {busy && <p role="status">{tr("Request in progress…")}</p>}
            {error && (
              <p className="loss" role="alert">
                {error}
              </p>
            )}
          </div>
          <div className="guide">
            <h4>
              <ShieldCheck size={18} /> {tr("Market data only")}{" "}
            </h4>
            {s.connected ? (
              <>
                <p>
                  {tr(
                    "Verify access requests daily SPY bars without saving them. To save bars, select Load SPY data, then Load in Data.",
                  )}{" "}
                </p>
                <p>
                  {tr(
                    "For options, select Options and capture a snapshot. Live orders are disabled.",
                  )}{" "}
                </p>
              </>
            ) : (
              <>
                <p>
                  {tr(
                    "On the Schwab portal, choose Trader API — Individual and Market Data Production. Open Dashboard → Apps → Create App.",
                  )}{" "}
                </p>
                <p>
                  {tr(
                    "Use the same Callback URL as in Wave. After approval, find both keys in App Details.",
                  )}{" "}
                </p>
              </>
            )}
            <a href={portal} target="_blank" rel="noopener noreferrer">
              {tr("Schwab Developer Portal")} <ArrowUpRight size={14} />
            </a>
            <p className="hint">
              {tr(
                "Enter your broker credentials only on the Schwab website. Keep keys and redirect URLs private.",
              )}{" "}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
export function SchwabNotice() {
  const s = useAPI("/v1/schwab", 10000);
  return (
    <div className="panel row">
      <strong>
        Charles Schwab ·{" "}
        {s.data?.connected
          ? s.data.verified
            ? tr("Access verified")
            : tr("Connected")
          : s.data?.locked
            ? tr("Unlock your profile")
            : tr("Connection required")}
      </strong>
      <a href="#settings/schwab" className="btn">
        {tr("Configure Schwab")}{" "}
      </a>
    </div>
  );
}
