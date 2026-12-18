import os
import tempfile
import unittest
from datetime import UTC, date, datetime, timedelta
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.api import create_app
from app.catalog import Catalog
from app.domain import Request, intervals, now
from app.providers import Alpaca, Demo, ProviderError, Schwab, bar, providers
from app.storage import DataService
from app.worker import run_one

DAILY = dict(symbol="SPY", source="demo", kind="bars", frame="1d",
             start="2025-03-03", end="2025-03-14")
CHAIN = dict(symbol="SPY", source="demo", kind="chain")


class MarketTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.cat = Catalog(temp.name)
        self.store = DataService(self.cat)
        self.req = Request(**DAILY)
        self.rows = Demo().fetch(self.req)

    def history(self, as_of=None):
        return self.store.history("demo", "SPY", "1d", self.req.start, self.req.end, as_of)

    def test_history_dedup_revision_and_asof(self):
        before = now() - timedelta(days=1)
        self.assertEqual(self.store.publish(self.req, self.rows), (10, 10, 0))
        self.assertEqual(self.store.publish(self.req, self.rows)[0], 0)
        original = self.history()[0]
        self.assertEqual(self.history(before), [])
        changed = self.rows[0].model_copy(update={"volume": 999})
        self.assertEqual(self.store.publish(self.req, [changed])[0], 1)
        self.assertEqual(len(self.history()), 10)
        self.assertEqual(self.history()[0]["volume"], 999)
        self.assertEqual(self.history(original["received_at"])[0], original)
        self.assertEqual(self.store.publish(self.req, self.rows)[0], 1)
        self.assertEqual(self.history()[0]["volume"], original["volume"])
        self.assertEqual(self.store.history("alpaca", "SPY", "1d", self.req.start, self.req.end), [])

    def test_conflict_no_partial_publication(self):
        with self.assertRaises(ValueError):
            self.store.publish(self.req, self.rows + [self.rows[0].model_copy(update={"volume": 3})])
        self.assertFalse(self.history())

    def test_us_eastern_daylight_saving(self):
        self.assertEqual(self.rows[0].event_at.hour, 5)
        self.assertEqual(self.rows[-1].event_at.hour, 4)
        self.assertLess(self.rows[0].event_at, self.rows[0].available_at)

    def test_invalid_bar(self):
        with self.assertRaises(ValidationError):
            bar(now(), "1m", 7, 5, 1, 2, 1)

    def test_ranges(self):
        req = Request(**{**DAILY, "source": "schwab", "frame": "1m"})
        chunks = list(intervals(req))
        self.assertEqual(len(chunks), 3)
        self.assertEqual(chunks[0].end + timedelta(days=1), chunks[1].start)
        self.assertEqual(chunks[-1].end, req.end)

    def test_gaps_exclude_overnight(self):
        req = Request(**{**DAILY, "source": "alpaca", "frame": "1m"})
        t = datetime(2025, 3, 3, 14, 30, tzinfo=UTC)
        rows = [bar(t + timedelta(minutes=m), "1m", 7, 8, 6, 7, 1) for m in (0, 3, 1440)]
        self.store.publish(req, rows)
        self.assertEqual([g["missing_minutes"] for g in
            self.store.gaps("alpaca", "SPY", req.start, req.end)], [2])

    def test_chain_snapshots_and_registry(self):
        req = Request(**CHAIN)
        rows = Demo().fetch(req)
        self.store.publish(req, rows)
        first = self.store.chain("demo", "SPY")
        self.store.publish(req, rows[:2])
        self.assertEqual(len(self.cat.instruments("SPY", "option")), 10)
        self.assertEqual(len(self.store.chain("demo", "SPY")), 2)
        self.assertEqual(len(self.store.chain("demo", "SPY", first[0]["received_at"])), 10)
        self.assertEqual(self.store.chain("schwab", "SPY"), [])

    def test_restart_and_recurring_cancel(self):
        jid = self.cat.submit(Request(**CHAIN, repeat_seconds=300))
        self.cat.claim()
        cat = Catalog(self.cat.root)
        cat.recover()
        self.assertTrue(run_one(cat, {"demo": Demo()}))
        self.assertEqual(cat.jobs(jid)[0]["state"], "scheduled")
        self.assertFalse(run_one(cat, {"demo": Demo()}))
        self.assertTrue(cat.cancel(jid))
        self.assertFalse(cat.cancel(jid))
        self.assertEqual(cat.events(0)[-1]["topic"], "job.cancelled")

    def test_missing_credentials_no_fallback(self):
        with patch.dict(os.environ, {}, clear=True):
            jid = self.cat.submit(Request(**{**CHAIN, "source": "schwab"}))
            run_one(self.cat, providers(None))
            self.assertEqual(self.cat.jobs(jid)[0]["state"], "failed")
            self.assertFalse(self.cat.files("demo", "SPY", "chain"))

    def test_http_and_websocket(self):
        app = create_app(self.cat.root, background=False)
        with TestClient(app, base_url="http://localhost") as client:
            self.assertEqual(client.get("/openapi.json").status_code, 200)
            self.assertEqual(client.post("/v1/jobs", json=CHAIN,
                                         headers={"origin": "https://example.org"}).status_code, 403)
            for change in ({"symbol": "../bad"}, {"start": "2025-09-01"}, {"extra": "oops"}):
                self.assertEqual(client.post("/v1/jobs", json={**DAILY, **change}).status_code, 422)
            jid = client.post("/v1/jobs", json={**DAILY, "symbol": "spy"}).json()["id"]
            with client.websocket_connect("ws://localhost/v1/events/ws") as ws:
                self.assertEqual(ws.receive_json()["payload"]["id"], jid)
            run_one(self.cat, {"demo": Demo()})
            params = {k: v for k, v in DAILY.items() if k != "kind"}
            self.assertEqual(len(client.get("/v1/bars", params=params).json()["rows"]), 10)
            self.assertEqual(client.get("/v1/jobs/" + jid).json()["state"], "done")
            self.assertEqual(client.get("/v1/instruments").json()[0]["symbol"], "SPY")
            self.assertEqual(client.get("/v1/jobs/missing").status_code, 404)

    def adapter(self, cls, handler):
        client = httpx.Client(transport=httpx.MockTransport(handler))
        self.addCleanup(client.close)
        return cls(client, {"Authorization": "test"}, sleep=lambda _: None)

    def test_schwab_chain(self):
        def response(r):
            self.assertEqual(r.url.path, "/marketdata/v1/chains")
            return httpx.Response(200, json={"symbol": "SPY", "status": "SUCCESS",
                "callExpDateMap": {"2025-03-21:8": {"100.0": [{"symbol": "SPY   250321C00100000",
                "strikePrice": 100.0, "bid": 0.5, "ask": 0.4, "multiplier": 50,
                "nonStandard": True, "quoteTimeInLong": 1741291200000}]}}, "putExpDateMap": {}})
        row = self.adapter(Schwab, response).fetch(Request(**{**CHAIN, "source": "schwab"}))[0]
        self.assertTrue(row.adjusted)
        self.assertEqual(row.quality(now()), "crossed")
        self.assertEqual(row.expiration, date(2025, 3, 21))

    def test_schwab_pricehistory(self):
        def response(r):
            self.assertEqual(r.url.params["frequencyType"], "daily")
            return httpx.Response(200, json={"symbol": "SPY", "candles": [
                dict(open=100, close=101, high=101, low=100, volume=300, datetime=1741291200000)]})
        row = self.adapter(Schwab, response).fetch(Request(**{**DAILY, "source": "schwab"}))[0]
        self.assertEqual(row.close, 101)

    def test_alpaca_pagination_and_retry(self):
        calls = []
        def response(r):
            calls.append(r.url)
            if len(calls) == 1:
                return httpx.Response(429)
            token = r.url.params.get("page_token")
            day = "04" if token else "03"
            return httpx.Response(200, json={"bars": {"SPY": [dict(
                t=f"2025-03-{day}T05:00:00Z", o=1, h=2, l=1, c=2, v=3)]},
                "next_page_token": None if token else "next"})
        rows = self.adapter(Alpaca, response).fetch(Request(**{**DAILY, "source": "alpaca"}))
        self.assertEqual(len(rows), 2)
        self.assertEqual(len(calls), 3)

    def test_denied_no_secret_in_error(self):
        with self.assertRaisesRegex(ProviderError, "^Provider HTTP 401$"):
            self.adapter(Schwab, lambda _: httpx.Response(401, text="secret")).fetch(
                Request(**{**CHAIN, "source": "schwab"}))
