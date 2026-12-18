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
          "Отключить Alpaca и удалить профиль из Wave? Котировки останутся. Ключи у поставщика не отзываются.",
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
      if (!r.ok) throw Error(result.detail || "Не удалось выполнить запрос");
      client.setQueryData(["/v1/alpaca"], result);
      if (action === "disconnect") save(false);
    } catch (e) {
      fail(e instanceof Error ? e.message : "Не удалось связаться с сервером");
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
          <small>Market Data API · акции и ETF</small>
        </div>
        <div className="right" />
        <span className="badge">
          <i className={s?.verified ? "on" : ""} />
          {providers.isError || state.isError
            ? "Нет связи"
            : providers.isLoading || state.isLoading
              ? "Проверка…"
              : s?.locked
                ? "Профиль заблокирован"
                : s?.verified
                  ? "Доступ проверен"
                  : ready
                    ? "Ключи заданы"
                    : "Не подключено"}
        </span>
      </div>
      <div className="broker-grid">
        <div>
          {providers.isError || state.isError ? (
            <>
              <p>Нет связи с сервером Wave. Проверьте, запущен ли он.</p>
              <button
                onClick={() => {
                  void providers.refetch();
                  if (available) void state.refetch();
                }}
              >
                Повторить
              </button>
            </>
          ) : providers.isLoading || state.isLoading ? (
            <p>Проверка сервера…</p>
          ) : !available ? (
            <>
              <h4>Ввод ключей недоступен</h4>
              <p>
                Эта версия сервера читает APCA_API_KEY_ID и APCA_API_SECRET_KEY
                только при запуске. Для настройки из приложения запустите сервер
                0.4.0 из полного архива Wave v1.4.
              </p>
              {ready && (
                <a
                  className="btn"
                  href="#data"
                  onClick={() => set({ source: "alpaca", frame: "1d" })}
                >
                  Перейти к данным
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
                        ? "Зашифрованный профиль"
                        : s.mode === "environment"
                          ? "Ключи из окружения сервера"
                          : "До остановки сервера"}
                    </h4>
                    {s.verified && (
                      <div className="verified">
                        <CircleCheck size={18} />
                        SPY · получено свечей за 14 дней — {s.verified.count}
                        <br />
                        {new Date(s.verified.at * 1000).toLocaleString("ru")}
                      </div>
                    )}
                    <div className="bar">
                      <button
                        className="primary"
                        disabled={!!busy}
                        onClick={() => void act("test")}
                      >
                        Проверить доступ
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
                        К загрузке SPY
                      </a>
                    </div>
                  </>
                ) : (
                  <form className="stack" onSubmit={submit} autoComplete="off">
                    <h4>
                      {s.locked ? "Разблокировка профиля" : "Ключи доступа"}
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
                          Сохранить на сервере в зашифрованном виде
                        </label>
                      </>
                    )}
                    {s.locked && s.old_profile ? (
                      <label>
                        Старая парольная фраза Volna для однократного переноса
                        <input
                          name="password"
                          type="password"
                          required
                          minLength={12}
                          maxLength={512}
                          placeholder="Не менее 12 символов"
                          autoComplete="new-password"
                        />
                      </label>
                    ) : (
                      <small>
                        {s.locked
                          ? "Восстановите profiles.key и перезапустите сервер или удалите профиль и подключитесь заново."
                          : remember
                            ? "Профиль откроется автоматически под текущим пользователем Linux."
                            : "Ключи останутся в памяти до остановки сервера."}
                      </small>
                    )}
                    <button
                      className="primary"
                      disabled={!!busy || (s.locked && !s.old_profile)}
                    >
                      {s.locked ? "Разблокировать" : "Проверить и подключить"}
                    </button>
                  </form>
                )}
                {s.environment && (
                  <small>
                    При запуске сервер получает ключи из окружения. После
                    удаления профиля при следующем запуске снова будут
                    использованы эти ключи.
                  </small>
                )}
                {(s.saved || s.connected) && (
                  <div>
                    <button
                      disabled={!!busy}
                      onClick={() => void act("disconnect")}
                    >
                      {s.locked ? "Удалить профиль" : "Отключить"}
                    </button>
                  </div>
                )}
              </div>
            )
          )}
          {busy && <p role="status">Выполняется запрос…</p>}
          {error && (
            <p role="alert" className="loss">
              {error}
            </p>
          )}
        </div>
        <div className="guide">
          <h4>Где взять ключи</h4>
          <p>
            1. Откройте{" "}
            <a
              href="https://app.alpaca.markets/"
              target="_blank"
              rel="noreferrer"
            >
              кабинет Alpaca
            </a>{" "}
            и найдите раздел API Keys.
          </p>
          <p>
            2. Если ключей ещё нет, нажмите Generate New Keys. Сохраните
            секретный ключ при создании.
          </p>
          <p>
            3. Введите оба ключа в Wave. При подключении сервер запросит дневные
            свечи SPY за последние 14 завершённых дней.
          </p>
          <p className="hint">
            Доступны сделки IEX и свечи от одной секунды. Опционные цепочки в
            Wave загружаются через Schwab.
          </p>
        </div>
      </div>
    </section>
  );
}
