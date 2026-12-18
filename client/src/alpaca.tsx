import { tr, locale, message } from "./i18n.ts";
import { useState, type FormEvent } from "react";
import { KeyRound, LockKeyhole, CircleCheck } from "lucide-react";
import { client, useAPI, set, day, ticker } from "./core";

type Action = "connect" | "test" | "lock" | "unlock" | "disconnect";
export function AlpacaSettings() {
  const providers = useAPI("/v1/providers", 10000);
  const available = !!providers.data?.alpaca?.settings;
  const state = useAPI("/v1/alpaca", 10000, available);
  const s = state.data;
  const [remember, save] = useState(false),
    [busy, pending] = useState(""),
    [error, fail] = useState("");
  async function act(action: Action, body: object = {}) {
    if (
      busy ||
      (action === "disconnect" &&
        !confirm(
          tr(
            "Disconnect Alpaca and delete the Wave profile? Market data will be kept. Your Alpaca keys will remain valid.",
          ),
        ))
    )
      return;
    pending(action);
    fail("");
    try {
      const r = await fetch("/v1/alpaca/" + action, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Volna-UI": "1" },
        body: JSON.stringify(body),
        cache: "no-store",
        signal: AbortSignal.timeout(44000),
      });
      const result = await r.json();
      if (!r.ok) throw Error(message(result.detail) || tr("Request failed"));
      client.setQueryData(["/v1/alpaca"], result);
      if (action === "disconnect") save(false);
    } catch (e) {
      fail(e instanceof Error ? e.message : tr("Could not reach the server"));
    } finally {
      pending("");
      void state.refetch();
      void providers.refetch();
    }
  }
  function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const form = ev.currentTarget,
      values = Object.fromEntries(new FormData(form));
    for (const field of form.querySelectorAll("input[type=password]"))
      (field as HTMLInputElement).value = "";
    void act(s.locked ? "unlock" : "connect", {
      ...values,
      remember,
      migrate: true,
    });
  }
  const ready = available
    ? s?.connected
    : providers.data?.alpaca?.credentials_present;
  return (
    <section className="panel broker" aria-label="Alpaca IEX">
      <div className="broker-head">
        <div className="mark">
          <KeyRound size={22} />
        </div>
        <div>
          <h3>Alpaca IEX</h3>
          <small>{tr("Market Data API · Stocks and ETFs")}</small>
        </div>
        <div className="right" />
        <span className="badge">
          <i className={s?.verified ? "on" : ""} />
          {providers.isError || state.isError
            ? tr("Offline")
            : providers.isLoading || state.isLoading
              ? tr("Checking…")
              : s?.locked
                ? tr("Profile locked")
                : s?.verified
                  ? tr("Access verified")
                  : ready
                    ? tr("Keys configured")
                    : tr("Not connected")}
        </span>
      </div>
      <div className="broker-grid">
        <div>
          {providers.isError || state.isError ? (
            <>
              <p>
                {tr("Cannot reach the Wave server. Check that it is running.")}
              </p>
              <button
                onClick={() => {
                  void providers.refetch();
                  if (available) void state.refetch();
                }}
              >
                {tr("Retry")}{" "}
              </button>
            </>
          ) : providers.isLoading || state.isLoading ? (
            <p>{tr("Checking server…")}</p>
          ) : !available ? (
            <>
              <h4>{tr("Key entry unavailable")}</h4>
              <p>
                {tr(
                  "This server reads APCA_API_KEY_ID and APCA_API_SECRET_KEY only at startup. Start the server included with Wave to configure access in the app.",
                )}{" "}
              </p>
              {ready && (
                <a
                  className="btn"
                  href="#data"
                  onClick={() => set({ source: "alpaca", frame: "1d" })}
                >
                  {tr("Go to Data")}{" "}
                </a>
              )}
            </>
          ) : (
            s && (
              <div className="stack">
                {s.connected ? (
                  <>
                    <h4>
                      {s.mode === "encrypted"
                        ? tr("Encrypted profile")
                        : s.mode === "environment"
                          ? tr("Keys from the server environment")
                          : tr("Until the server stops")}
                    </h4>
                    {s.verified && (
                      <div className="verified">
                        <CircleCheck size={18} />
                        {tr("SPY · Bars received over 14 days —")}{" "}
                        {s.verified.count}
                        <br />
                        {new Date(s.verified.at * 1000).toLocaleString(locale)}
                      </div>
                    )}
                    <div className="bar">
                      <button
                        className="primary"
                        disabled={!!busy}
                        onClick={() => void act("test")}
                      >
                        {tr("Verify access")}{" "}
                      </button>
                      <a
                        className="btn"
                        href="#data"
                        onClick={() => {
                          ticker("SPY");
                          set({
                            source: "alpaca",
                            frame: "1d",
                            start: day(-30),
                            end: day(-1),
                          });
                        }}
                      >
                        {tr("Load SPY data")}{" "}
                      </a>
                    </div>
                  </>
                ) : (
                  <form className="stack" onSubmit={submit} autoComplete="off">
                    <h4>
                      {s.locked ? tr("Unlock profile") : tr("API credentials")}
                    </h4>
                    {!s.locked && (
                      <>
                        <label>
                          API Key ID
                          <input
                            name="key"
                            required
                            type="password"
                            autoComplete="off"
                            maxLength={1024}
                          />
                        </label>
                        <label>
                          Secret Key
                          <input
                            required
                            name="secret"
                            type="password"
                            autoComplete="new-password"
                            maxLength={1024}
                          />
                        </label>
                        <label className="remember">
                          <input
                            type="checkbox"
                            checked={remember}
                            onChange={(e) => save(e.target.checked)}
                          />
                          {tr("Save encrypted credentials on the server")}{" "}
                        </label>
                      </>
                    )}
                    {s.locked && s.old_profile ? (
                      <label>
                        {tr("Previous Volna passphrase for one-time migration")}{" "}
                        <input
                          name="password"
                          type="password"
                          required
                          minLength={12}
                          maxLength={512}
                          placeholder={tr("At least 12 characters")}
                          autoComplete="new-password"
                        />
                      </label>
                    ) : (
                      <small>
                        {s.locked
                          ? tr(
                              "Restore profiles.key and restart the server, or delete the profile and reconnect.",
                            )
                          : remember
                            ? tr(
                                "The profile will unlock automatically for the current Linux user.",
                              )
                            : tr("Keys stay in memory until the server stops.")}
                      </small>
                    )}
                    <button
                      className="primary"
                      disabled={!!busy || (s.locked && !s.old_profile)}
                    >
                      {s.locked ? tr("Unlock") : tr("Verify and connect")}
                    </button>
                  </form>
                )}
                {s.environment && (
                  <small>
                    {tr(
                      "The server reads keys from its environment at startup. If you delete the profile, it will use those keys again on the next start.",
                    )}{" "}
                  </small>
                )}
                {(s.saved || s.connected) && (
                  <div>
                    <button
                      disabled={!!busy}
                      onClick={() => void act("disconnect")}
                    >
                      {s.locked ? tr("Delete profile") : tr("Disconnect")}
                    </button>
                  </div>
                )}
              </div>
            )
          )}
          {busy && <p role="status">{tr("Request in progress…")}</p>}
          {error && (
            <p role="alert" className="loss">
              {error}
            </p>
          )}
        </div>
        <div className="guide">
          <h4>{tr("Where to get your keys")}</h4>
          <p>
            {tr("1. Open the")}{" "}
            <a
              href="https://app.alpaca.markets/"
              target="_blank"
              rel="noreferrer"
            >
              {tr("Alpaca dashboard")}{" "}
            </a>{" "}
            {tr("and find API Keys.")}{" "}
          </p>
          <p>
            {tr(
              "2. If you have no keys, select Generate New Keys. Save the secret key when it appears.",
            )}{" "}
          </p>
          <p>
            {tr(
              "3. Enter both keys in Wave. The server will request daily SPY bars for the last 14 complete days to verify access.",
            )}{" "}
          </p>
          <p className="hint">
            {tr(
              "IEX trades and bars from one second are available. Use Schwab for option chains.",
            )}{" "}
          </p>
        </div>
      </div>
    </section>
  );
}
