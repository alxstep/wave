import os
import threading
import tempfile
import unittest
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from app.api import create_app
from app.catalog import Catalog
from app.domain import Request
from app.providers import ProviderError, Schwab
from app.schwab_auth import DEFAULT, SchwabSession
from app.worker import WorkerAccess, respond
from multiprocessing import Pipe


def mock(req):
    assert req.url.host == "api.schwabapi.com"
    if req.url.path == "/v1/oauth/token":
        fields = parse_qs(req.content.decode())
        if fields["grant_type"] == ["authorization_code"]:
            assert fields["code"] == ["abc+/="]
            token = "demo-access-original"
        else:
            assert fields["refresh_token"] == ["demo-refresh-secret"]
            token = "demo-access-fresh"
        return httpx.Response(200, json={"access_token":token, "expires_in":1800,
                                       "refresh_token":"demo-refresh-secret"})
    assert req.url.path.endswith("pricehistory")
    return httpx.Response(200,json={"symbol":"SPY","candles":[{"open":12}]})


class SchwabTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        clean = patch.dict(os.environ, {}, clear=True)
        clean.start()
        self.addCleanup(clean.stop)
        self.session = SchwabSession(self.root, httpx.MockTransport(mock))
        self.settings = dict(key="sample-app",secret="sample-secret",callback=DEFAULT,
                             remember=True,password="different-local-password")

    def begin(self):
        url = self.session.action("begin",self.settings)["url"]
        self.assertNotIn("sample-secret",url)
        args = parse_qs(urlsplit(url).query)
        return DEFAULT+"/?"+urlencode({"code":"abc+/=","state":args["state"][0]})

    def test_forgery_and_replay(self):
        url = self.begin()
        for bad in (url+"1",url.replace("127.0.0.1","example.org"),url+"&code=bad"):
            with self.assertRaises(ProviderError):
                self.session.action("complete",dict(redirect=bad))
        self.session.action("complete",dict(redirect=url))
        with self.assertRaises(ProviderError):
            self.session.action("complete",dict(redirect=url))

    def test_roundtrip(self):
        self.session.action("complete",dict(redirect=self.begin()))
        self.assertEqual(self.session.action("test",{})["verified"]["count"],1)
        blob = self.session.file.read_bytes()
        self.assertEqual(self.session.file.stat().st_mode & 0o777,0o600)
        for text in (b"demo-access-original",b"demo-refresh-secret",b"sample-secret"):
            self.assertNotIn(text,blob)
            self.assertNotIn(text,str(self.session.status()).encode())
        fresh = SchwabSession(self.root, httpx.MockTransport(mock))
        self.assertTrue(fresh.status()["locked"])
        with self.assertRaises(ProviderError):
            fresh.action("unlock",dict(password="wrong-password"))
        fresh.action("unlock",self.settings)
        fresh.info["expires"] = 0
        self.assertEqual(fresh.token(),"demo-access-fresh")
        self.assertNotEqual(fresh.file.read_bytes(),blob)
        fresh.action("disconnect",{})
        self.assertFalse(fresh.file.exists())
        with self.assertRaises(ProviderError):
            fresh.token()

    def test_ipc_refresh_after_401(self):
        self.session.action("complete",dict(redirect=self.begin()))
        seen = []

        def endpoint(req):
            seen.append(req.headers["Authorization"])
            if len(seen) == 1:
                return httpx.Response(401)
            return httpx.Response(200,json={"status":"SUCCESS"})
        a,b = Pipe()
        thread = threading.Thread(target=respond,args=(a,self.session),daemon=True)
        thread.start()
        with b, httpx.Client(transport=httpx.MockTransport(endpoint)) as c:
            provider = Schwab(c,{})
            provider.access = WorkerAccess(b)
            self.assertEqual(provider.get(provider.base+"chains")["status"],"SUCCESS")
            self.assertEqual(seen,["Bearer demo-access-original","Bearer demo-access-fresh"])
            self.session.action("disconnect",{})
            with self.assertRaises(ProviderError):
                provider.get(provider.base+"chains")
        thread.join(1)
        self.assertFalse(thread.is_alive())

    def test_locked_jobs_wait(self):
        cat=Catalog(self.root)
        cat.submit(Request(source="schwab",symbol="SPY",kind="chain"))
        other=cat.submit(Request(source="demo",symbol="SPY",kind="chain"))
        self.assertEqual(cat.claim(False)[0],other)
        self.assertIsNone(cat.claim(False))
        self.assertEqual(cat.claim(True)[1].source,"schwab")

    def test_api_no_secret_echo(self):
        with TestClient(create_app(self.root,background=False),base_url="http://localhost") as c:
            h={"X-Volna-UI":"1"}
            target="/v1/schwab/token"
            body={"token":"temporary-test-token"}
            self.assertEqual(c.post(target,json=body).status_code,403)
            self.assertEqual(c.post(target,json=body,headers={**h,"origin":"https://other.invalid"}).status_code,403)
            result=c.post(target,json=body,headers=h)
            self.assertTrue(result.json()["connected"])
            self.assertNotIn(body["token"],result.text+c.get("/v1/schwab").text)
            self.assertFalse(c.post("/v1/schwab/disconnect",json={},headers=h).json()["connected"])
            self.assertFalse(c.get("/v1/providers").json()["schwab"]["credentials_present"])
            invalid=c.post(target,json={"token":{"bad":body["token"]}},headers=h)
            self.assertNotIn(body["token"],invalid.text)
            self.assertEqual(invalid.status_code,400)

    def test_callback_constraints(self):
        for u in ["http://127.0.0.1:8182","https://127.0.0.1.evil.example",
                  "https://127.0.0.1:8770","https://127.0.0.1:8182?bad"]:
            with self.assertRaises(ProviderError):
                self.session.action("begin",{**self.settings,"callback":u})
