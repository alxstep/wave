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
const local = (t: number) => new Date(t * 1000).toLocaleString("ru");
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
      fail("Срок ссылки истёк. Начните подключение заново.");
    }, 600000);
    return () => clearTimeout(t);
  }, [url]);
  async function act(action: Action, params: object = {}) {
    if (busy) return;
    if (
      action === "disconnect" &&
      !confirm(
        "Удалить данные подключения из Wave? Сохранённые котировки останутся. Отозвать разрешение у брокера можно на сайте Schwab.",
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
      if (!r.ok) throw Error(result.detail || "Запрос отклонён");
      if (action === "begin") {
        const target = new URL(result.url);
        if (
          target.origin !== "https://api.schwabapi.com" ||
          target.pathname !== "/v1/oauth/authorize"
        )
          throw Error("Неизвестный адрес авторизации");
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
      fail(e instanceof Error ? e.message : "Ошибка связи с сервером");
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
    ? "Нет соединения"
    : s.locked
      ? "Профиль заблокирован"
      : s.reconnect
        ? "Повторите вход"
        : s.verified
          ? "Доступ проверен"
          : s.connected
            ? "Подключено · без проверки"
            : "Не подключено";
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
              ? "Проверка сервера…"
              : "Для подключения запустите сервер Wave версии 0.2.0 или новее."}
          </strong>{" "}
          <button onClick={() => status.refetch()}>Повторить</button>
        </div>
      ) : (
        <div className="broker-grid">
          <div>
            {url ? (
              <div className="stack">
                <strong>Подтверждение доступа</strong>
                <a
                  className="btn primary"
                  target="_blank"
                  rel="noreferrer noopener"
                  href={url}
                >
                  Войти на сайте Schwab <ArrowUpRight />
                </a>
                <p>
                  Подтвердите доступ к рыночным данным и дождитесь перехода на
                  127.0.0.1. Если браузер сообщает об отказе в соединении,
                  скопируйте весь адрес из адресной строки. Сразу вставьте его
                  ниже.
                </p>
                <form
                  key="callback"
                  autoComplete="off"
                  className="stack"
                  onSubmit={submit("complete")}
                >
                  <label>
                    Адрес после подтверждения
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
                      Завершить подключение
                    </button>
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => act("cancel")}
                    >
                      Отменить
                    </button>
                  </div>
                </form>
              </div>
            ) : s.locked && !s.old_profile ? (
              <div className="stack">
                <strong>Ключ профиля недоступен</strong>
                <p>
                  Восстановите profiles.key и перезапустите сервер или удалите
                  профиль и подключитесь заново.
                </p>
                <button onClick={() => act("disconnect")}>
                  Удалить профиль
                </button>
              </div>
            ) : s.locked ? (
              <form
                className="stack"
                key="unlock"
                autoComplete="off"
                onSubmit={submit("unlock")}
              >
                <strong>Перенести прежний профиль</strong>
                <label>
                  Старая парольная фраза Volna для однократного переноса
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
                    <LockKeyhole /> Разблокировать
                  </button>
                  <button
                    type="button"
                    className="danger"
                    disabled={!!busy}
                    onClick={() => act("disconnect")}
                  >
                    Удалить профиль
                  </button>
                </div>
              </form>
            ) : s.connected || s.reconnect ? (
              <div className="stack">
                <strong>
                  {s.mode === "oauth"
                    ? "OAuth 2.0"
                    : s.mode === "environment"
                      ? "Токен окружения"
                      : "Временный токен"}
                </strong>
                <p>
                  {s.saved
                    ? "Профиль зашифрован на сервере. "
                    : "Только текущий сеанс сервера. "}
                  {s.refreshable
                    ? "Токен обновится при следующем запросе, если срок подходит к концу."
                    : "Обновление вручную."}
                </p>
                {s.expires && (
                  <small>
                    Срок текущего access token до {local(s.expires)}
                  </small>
                )}
                {s.verified && (
                  <div className="verified">
                    <CircleCheck size={18} /> SPY · дневных свечей получено{" "}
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
                      <RefreshCw /> Проверить доступ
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
                      К загрузке SPY
                    </button>
                  )}
                  {s.mode === "oauth" && (
                    <button
                      disabled={!!busy}
                      onClick={() => act("begin", { reuse: true })}
                    >
                      Повторить вход
                    </button>
                  )}
                  <button
                    className="danger"
                    disabled={!!busy}
                    onClick={() => act("disconnect")}
                  >
                    Отключить
                  </button>
                </div>
                {s.environment && (
                  <small>
                    В окружении сервера задан старый токен. При перезапуске он
                    может снова активироваться.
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
                    Готовый токен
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
                          placeholder="Из App Details"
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
                          placeholder="Из App Details"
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
                          title="Скопировать адрес"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(cb);
                              notify("Адрес скопирован");
                            } catch {
                              notify("Выделите и скопируйте адрес вручную");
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
                      Сохранить зашифрованный профиль на сервере
                    </label>
                    {remember && (
                      <small>
                        Профиль откроется автоматически под текущим
                        пользователем Linux.
                      </small>
                    )}
                    <div className="bar">
                      <button className="primary" disabled={!!busy}>
                        <KeyRound /> Начать подключение
                      </button>
                      <small>Шаг 1 из 2</small>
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
                        placeholder="Только токен, без Bearer"
                      />
                    </label>
                    <p>
                      Временный доступ до истечения токена или остановки
                      сервера. Для автоматического обновления используйте OAuth
                      2.0.
                    </p>
                    <button className="primary" disabled={!!busy}>
                      Применить токен
                    </button>
                  </form>
                )}
              </>
            )}
            {busy && <p role="status">Выполняется запрос…</p>}
            {error && (
              <p className="loss" role="alert">
                {error}
              </p>
            )}
          </div>
          <div className="guide">
            <h4>
              <ShieldCheck size={18} /> Доступ только к рыночным данным
            </h4>
            {s.connected ? (
              <>
                <p>
                  «Проверить доступ» запрашивает дневные свечи SPY без
                  сохранения. Для записи нажмите «К загрузке SPY», затем
                  «Загрузить» в разделе «Данные».
                </p>
                <p>
                  Для опционов выберите «Опционы» и сделайте снимок. Доступ к
                  реальным заявкам отсутствует.
                </p>
              </>
            ) : (
              <>
                <p>
                  На портале Schwab выберите Trader API — Individual и Market
                  Data Production. Откройте Dashboard → Apps → Create App.
                </p>
                <p>
                  Укажите тот же Callback URL, что в Wave. После одобрения
                  приложения возьмите оба ключа в App Details.
                </p>
              </>
            )}
            <a href={portal} target="_blank" rel="noopener noreferrer">
              Портал разработчика Schwab <ArrowUpRight size={14} />
            </a>
            <p className="hint">
              Вводите логин и пароль брокера только на сайте Schwab. Не
              передавайте ключи и адрес подтверждения другим людям.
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
            ? "Доступ проверен"
            : "Подключено"
          : s.data?.locked
            ? "Разблокируйте профиль"
            : "Требуется подключение"}
      </strong>
      <a href="#settings/schwab" className="btn">
        Настроить Schwab
      </a>
    </div>
  );
}
