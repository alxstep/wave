import os
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path

import httpx
from fastapi.testclient import TestClient

from app.api import create_app
from app.alpaca_auth import AlpacaSession
from app.providers import ProviderError


class TestAlpaca(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.data = dict(key="example-key-id", secret="example-private-value",
                         remember=True, password="long-passphrase-test")
        env = patch.dict(os.environ, APCA_API_KEY_ID="", APCA_API_SECRET_KEY="")
        env.start()
        self.addCleanup(env.stop)

    def session(self):
        def handle(req):
            self.assertEqual(req.url.host, "data.alpaca.markets")
            self.assertEqual(req.url.params["feed"], "iex")
            if req.headers['APCA-API-SECRET-KEY'] != self.data["secret"]:
                return httpx.Response(403)
            return httpx.Response(200, json={"bars":{"SPY":[dict(
                t="2026-02-12T05:00:00Z", o=100, h=101, l=99, c=100, v=1000)]}})
        return AlpacaSession(self.root, httpx.MockTransport(handle))

    def test_saved(self):
        s = self.session()
        r = s.action("connect", self.data)
        self.assertEqual(r["verified"]["count"], 1)
        self.assertEqual(s.file.stat().st_mode & 0o777, 0o600)
        for name in ("key","secret","password"):
            self.assertNotIn(self.data[name], str(r))
            self.assertNotIn(self.data[name].encode(), s.file.read_bytes())
        s = self.session()
        self.assertTrue(s.status()["locked"])
        with self.assertRaises(ProviderError):
            s.credentials()
        with self.assertRaises(ProviderError):
            s.action("unlock", {"password":"incorrect-phrase"})
        s.action("unlock", self.data)
        self.assertEqual(s.credentials()["APCA-API-KEY-ID"], self.data["key"])
        self.assertTrue(s.action("test", {})["verified"])
        self.assertTrue(s.action("lock", {})["locked"])
        self.assertFalse(s.action("disconnect", {})["saved"])

    def test_memory(self):
        s = self.session()
        s.action("connect", {**self.data, "remember":False})
        self.assertFalse(s.file.exists())
        with self.assertRaises(ProviderError):
            s.action("connect", {**self.data, "secret":"wrong"})
        self.assertEqual(s.credentials()["APCA-API-SECRET-KEY"], self.data["secret"])
        self.assertFalse(self.session().status()["connected"])

    def test_routes(self):
        with TestClient(create_app(self.root,background=False),base_url="http://localhost") as c:
            url = "/v1/alpaca/connect"
            headers = {"X-Volna-UI":"1"}
            self.assertEqual(c.post(url,json=self.data).status_code,403)
            self.assertEqual(c.post(url,json=self.data,headers={**headers, "origin":"https://other.invalid"}).status_code,403)
            bad = c.post(url,json={"secret":self.data["secret"]},headers=headers)
            self.assertEqual(bad.status_code,400)
            self.assertNotIn(self.data["secret"],bad.text)
            self.assertFalse(c.get("/v1/providers").json()["alpaca"]["credentials_present"])
            with patch.object(AlpacaSession,"probe",return_value={"count":4}):
                r = c.post(url,json=self.data,headers=headers)
                self.assertTrue(r.json()["connected"])
                self.assertTrue(c.get("/v1/providers").json()["alpaca"]["credentials_present"])
                self.assertNotIn(self.data["secret"],r.text+c.get("/v1/alpaca").text)
                self.assertFalse(c.post("/v1/alpaca/disconnect",json={},headers=headers).json()["connected"])
