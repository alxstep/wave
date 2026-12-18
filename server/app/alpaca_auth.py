"""Local Alpaca IEX profile. Only the worker IPC can read live credentials."""
import json
import os
import secrets
import threading
import time
from datetime import timedelta
from pathlib import Path

import httpx
from cryptography.fernet import InvalidToken

from .domain import NY, Request, now
from .providers import Alpaca, ProviderError
from .keyfile import restore,machine_box
from .schwab_auth import encryption, field, require, save_encrypted


class AlpacaSession:
    def __init__(self, root, transport=None):
        self.file = Path(root) / ".alpaca-v1.enc"
        self.transport = transport
        self.lock = threading.RLock()
        self.info, _, self.old_profile = restore(self.file)
        self.verified = None
        key, secret = os.getenv("APCA_API_KEY_ID"), os.getenv("APCA_API_SECRET_KEY")
        self.environment = bool(key and secret)
        if self.environment and not self.file.exists():
            self.info = dict(key=key, secret=secret, mode="environment")

    def status(self):
        with self.lock:
            saved = self.file.exists()
            return dict(connected=bool(self.info), saved=saved, locked=saved and not self.info, old_profile=self.old_profile,
                        mode=self.info.get("mode"), environment=self.environment,
                        verified=self.verified)

    @staticmethod
    def headers(info):
        return {"APCA-API-KEY-ID": info["key"], "APCA-API-SECRET-KEY": info["secret"]}

    def credentials(self):
        with self.lock:
            require(self.info, "Подключите Alpaca в настройках Wave.")
            return self.headers(self.info)

    def probe(self, info):
        end = now().astimezone(NY).date() - timedelta(days=1)
        req = Request(source="alpaca", symbol="SPY", kind="bars", frame="1d",
                      start=end - timedelta(days=13), end=end)
        try:
            with httpx.Client(transport=self.transport, timeout=9, follow_redirects=False) as client:
                rows = Alpaca(client, self.headers(info)).fetch(req)
        except ProviderError as exc:
            if str(exc) in ("Provider HTTP 401", "Provider HTTP 403"):
                raise ProviderError("Alpaca отклонила запрос. Проверьте оба ключа и доступ к IEX.") from None
            raise
        require(rows, "Alpaca не вернула дневные свечи SPY за две недели.")
        return dict(at=time.time(), count=len(rows))

    def action(self, operation, data):
        with self.lock:
            if operation == "connect":
                require(not self.file.exists(), "Сначала отключите сохранённый профиль.")
                info = dict(key=field(data, "key"), secret=field(data, "secret"), mode="session")
                box = None
                if data.get("remember") is True:
                    salt = secrets.token_bytes(16)
                    box = ((salt, encryption(data.get("password"), salt))
                           if data.get("password") else machine_box(self.file))
                    info["mode"] = "encrypted"
                verified = self.probe(info)
                save_encrypted(self.file, info, box)
                self.info, self.verified = info, verified
            elif operation == "test":
                require(self.info, "Сначала подключите Alpaca.")
                self.verified = None
                self.verified = self.probe(self.info)
            elif operation == "unlock":
                require(self.status()["locked"], "Нет заблокированного профиля.")
                blob = self.file.read_bytes()
                try:
                    info = json.loads(encryption(data.get("password"), blob[:16]).decrypt(blob[16:]))
                except InvalidToken:
                    raise ProviderError("Неверная парольная фраза или повреждён профиль.") from None
                if data.get("migrate"):
                    save_encrypted(self.file,info,machine_box(self.file))
                    self.old_profile=False
                self.info=info
            elif operation in ("lock", "disconnect"):
                if operation == "disconnect":
                    self.file.unlink(missing_ok=True)
                else:
                    require(self.file.exists(), "Профиль не сохранён.")
                self.info, self.verified = {}, None
            else:
                raise ProviderError("Неизвестное действие.")
            return self.status()
