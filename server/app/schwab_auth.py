"""One local Schwab Market Data connection. No brokerage login or order handling."""
import base64
import json
import os
import secrets
import tempfile
import threading
import time
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit

import httpx
from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives.kdf.scrypt import Scrypt
from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from .providers import ProviderError
from .keyfile import restore,machine_box

OAUTH = "https://api.schwabapi.com/v1/oauth/"
PROBE = "https://api.schwabapi.com/marketdata/v1/pricehistory"
DEFAULT = "https://127.0.0.1:8182"


def require(ok, message):
    if not ok:
        raise ProviderError(message)


def field(data, key, limit=1024):
    value = data.get(key, "")
    require(isinstance(value, str) and 0 < len(value.strip()) <= limit and
            value.isascii() and value.strip().isprintable(), "Проверьте заполнение полей.")
    return value.strip()


def callback(url):
    p = urlsplit(url)
    require(p.scheme == "https" and p.hostname == "127.0.0.1" and
            p.username is None and p.password is None and not p.query and not p.fragment
            and p.path in ("", "/") and p.port not in (8765, 8770)
            and p.netloc in ("127.0.0.1", f"127.0.0.1:{p.port}"),
            "Нужен HTTPS-адрес 127.0.0.1 без пути, например " + DEFAULT)
    return url


def encryption(password, salt):
    require(isinstance(password, str) and 12 <= len(password) <= 512,
            "Для сохранения укажите отдельную парольную фразу от 12 символов.")
    key = Scrypt(salt=salt, length=32, n=2**15, r=8, p=3).derive(password.encode())
    return Fernet(base64.urlsafe_b64encode(key))


def save_encrypted(path, info, box):
    if box is None:
        return
    salt, cipher = box
    blob = salt + cipher.encrypt(json.dumps(info).encode())
    tmp = None
    try:
        with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
            tmp = Path(f.name)
            f.write(blob)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    finally:
        if tmp:
            tmp.unlink(missing_ok=True)

class SchwabSession:
    def __init__(self, root, transport=None):
        self.file = Path(root) / ".schwab-v1.enc"
        self.transport = transport
        self.lock = threading.RLock()
        self.pending = None
        self.allowed = None
        self.box = None
        self.verified = None
        self.info, self.box, self.old_profile = restore(self.file)
        self.blocked = False
        self.legacy = bool(os.getenv("SCHWAB_ACCESS_TOKEN"))
        if self.legacy and not self.file.exists():
            self.info = dict(mode="environment", token=os.environ["SCHWAB_ACCESS_TOKEN"])

    def sync(self):
        if self.allowed is not None:
            if self.status()["connected"]:
                self.allowed.set()
            else:
                self.allowed.clear()

    def status(self):
        with self.lock:
            d = self.info
            saved = self.file.exists()
            connected = bool(d.get("token")) and not self.blocked
            return dict(connected=connected, mode=d.get("mode"), saved=saved,
                        locked=saved and self.box is None, old_profile=self.old_profile,
                        reconnect=self.blocked, expires=d.get("expires"),
                        refreshable=bool(d.get("refresh")), verified=self.verified,
                        callback=d.get("callback", DEFAULT), environment=self.legacy)

    def save(self, info, box):
        save_encrypted(self.file, info, box)

    def begin(self, data):
        require(not self.status()["locked"], "Сначала разблокируйте или удалите сохранённое подключение.")
        if data.get("reuse") and self.info.get("key"):
            cfg = {k:self.info[k] for k in ("key", "secret", "callback")}
            box = self.box
        else:
            cfg = dict(key=field(data, "key"), secret=field(data, "secret"),
                       callback=callback(field(data, "callback")))
            box = None
            if data.get("remember") is True:
                salt = secrets.token_bytes(16)
                box = ((salt, encryption(data.get("password"), salt))
                       if data.get("password") else machine_box(self.file))
            require(not self.file.exists() or box, "Сначала удалите прежнее сохранённое подключение.")
        state = secrets.token_urlsafe(32)
        self.pending = (time.monotonic()+600, state, cfg, box)
        return {"url": OAUTH+"authorize?"+urlencode(dict(response_type="code",
                client_id=cfg["key"], redirect_uri=cfg["callback"], state=state))}

    def exchange(self, cfg, **fields):
        with httpx.Client(transport=self.transport, timeout=12, follow_redirects=False) as c:
            r = c.post(OAUTH+"token", auth=(cfg["key"], cfg["secret"]),
                       data=fields, headers={"Accept":"application/json"})
        if r.status_code != 200:
            if fields["grant_type"] == "refresh_token" and r.status_code in (400,401,403):
                self.blocked = True
                self.sync()
                self.verified = None
                raise ProviderError("Требуется повторный вход на сайте Schwab.")
            raise ProviderError(f"Schwab OAuth HTTP {r.status_code}. Проверьте ключи, Callback URL и повторите вход.")
        payload = r.json()
        ttl = int(payload.get("expires_in", 1800))
        require(0 < ttl < 86400, "Неожиданный срок действия токена.")
        return dict(cfg, mode="oauth", token=field(payload, "access_token", 12000),
                    refresh=payload.get("refresh_token") or cfg.get("refresh"),
                    expires=time.time()+ttl)

    def complete(self, data):
        require(self.pending and self.pending[0] > time.monotonic(), "Начните подключение заново.")
        _, state, cfg, box = self.pending
        url = urlsplit(field(data, "redirect", 14000))
        expected = urlsplit(cfg["callback"])
        require(url.scheme == "https" and url.netloc == expected.netloc and
                url.path in ("","/") and not url.fragment, "Адрес не совпадает с Callback URL.")
        values = parse_qs(url.query, keep_blank_values=True)
        require(values.get("state") == [state], "Проверка state не пройдена. Используйте последнюю вкладку Schwab.")
        require("error" not in values and len(values.get("code", [])) == 1 and
                values["code"][0], "Schwab не выдал код. Подтвердите доступ и повторите вход.")
        self.pending = None
        info = self.exchange(cfg, grant_type="authorization_code", code=values["code"][0],
                             redirect_uri=cfg["callback"])
        self.save(info, box)
        self.info, self.box, self.blocked, self.verified = info, box, False, None

    def token(self, rejected=None):
        with self.lock:
            d = self.info
            require(d.get("token") and not self.blocked, "Откройте Настройки → Charles Schwab и подключите источник.")
            if rejected == d["token"] or d.get("expires", float("inf")) <= time.time()+75:
                if not d.get("refresh"):
                    self.blocked, self.verified = True, None
                    self.sync()
                    raise ProviderError("Токен истёк. Подключите Schwab повторно.")
                fresh = self.exchange(d, grant_type="refresh_token", refresh_token=d["refresh"])
                self.info = fresh
                self.save(fresh, self.box)
            return self.info["token"]

    def reject(self, token):
        with self.lock:
            if self.info.get("token") == token:
                self.blocked, self.verified = True, None
                self.sync()

    def probe(self):
        self.verified = None
        rejected = None
        for _ in range(2):
            token = self.token(rejected)
            with httpx.Client(transport=self.transport, timeout=10, follow_redirects=False) as c:
                r = c.get(PROBE, headers={"Authorization":"Bearer "+token},
                          params=dict(symbol="SPY", periodType="month", period=1,
                                      frequencyType="daily", frequency=1))
            if r.status_code != 401:
                break
            rejected = token
        if r.status_code == 401:
            self.reject(token)
        require(r.status_code == 200, f"Schwab HTTP {r.status_code}. Проверьте Market Data Production и срок доступа.")
        result = r.json()
        require(result.get("symbol") == "SPY" and result.get("candles"), "Schwab не вернул свечи SPY.")
        self.verified = {"at":time.time(), "count":len(result["candles"])}

    def action(self, operation, data):
        with self.lock:
            if operation == "begin":
                return self.begin(data)
            if operation == "complete":
                self.complete(data)
            elif operation == "token":
                require(not self.file.exists(), "Сначала удалите сохранённый профиль.")
                self.info = dict(mode="manual", token=field(data,"token",12000))
                self.pending, self.verified, self.box, self.blocked = None, None, None, False
            elif operation == "unlock":
                require(self.file.is_file() and not self.box, "Профиль уже открыт или отсутствует.")
                blob = self.file.read_bytes()
                cipher = encryption(data.get("password"), blob[:16])
                try:
                    info = json.loads(cipher.decrypt(blob[16:]))
                except InvalidToken:
                    raise ProviderError("Неверная парольная фраза или повреждён профиль.") from None
                box=(blob[:16],cipher)
                if data.get("migrate"):
                    box=machine_box(self.file)
                    self.save(info,box)
                    self.old_profile=False
                self.info, self.box, self.blocked = info, box, False
            elif operation == "cancel":
                self.pending = None
            elif operation == "test":
                self.probe()
            elif operation in ("disconnect", "lock"):
                if operation == "disconnect":
                    self.file.unlink(missing_ok=True)
                self.pending, self.box, self.verified = None, None, None
                self.info, self.blocked = {}, False
            else:
                raise ProviderError("Неизвестное действие.")
            self.sync()
            return self.status()


def mount(api, session, provider="schwab"):
    @api.get("/v1/" + provider, name="read_" + provider)
    def read_connection():
        return JSONResponse(session.status(), headers={"Cache-Control":"no-store"})

    @api.post("/v1/" + provider + "/{operation}", name="update_" + provider)
    async def update_connection(operation: str, request: Request):
        # Do not expose request inputs via model-validation errors or generated docs.
        if request.headers.get("x-volna-ui") != "1" or request.headers.get(
                "content-type","").split(";")[0] != "application/json" or request.url.query:
            raise HTTPException(403, "Используйте настройки Wave.")
        try:
            packet = await request.body()
            if len(packet)>16384:
                raise ValueError
            data = json.loads(packet)
            if not isinstance(data,dict):
                raise ValueError
            result = await run_in_threadpool(session.action, operation, data)
            return JSONResponse(result, headers={"Cache-Control":"no-store"})
        except ProviderError as exc:
            raise HTTPException(400,str(exc)) from None
        except httpx.HTTPError:
            raise HTTPException(502,"Не удалось связаться с поставщиком. Проверьте сеть и повторите.") from None
        except OSError:
            raise HTTPException(500, "Не удалось прочитать или сохранить профиль на сервере.") from None
        except Exception:
            raise HTTPException(400,"Некорректные поля или ответ поставщика. Проверьте настройки.") from None
