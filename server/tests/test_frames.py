from datetime import date, timedelta
import tempfile
import unittest

import httpx
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.api import create_app
from app.catalog import Catalog
from app.domain import Request, intervals
from app.frames import PRESETS, FAST
from app.providers import Alpaca, Schwab, ProviderError, Demo
from app.storage import DataService
from app.worker import run_one


class Frames(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.cat = Catalog(d.name)
        self.store = DataService(self.cat)
        self.day = date(2025,3,7)

    def request(self, frame, source="demo", days=0):
        return Request(source=source, kind="bars", symbol="SPY", frame=frame,
                       start=self.day, end=self.day+timedelta(days=days))

    def history(self, frame, source="demo", days=0, **opts):
        return self.store.history(source, "SPY", frame, self.day,
                                  self.day+timedelta(days=days), **opts)

    def demo(self, frame, days=0):
        req = self.request(frame, days=days)
        jid = self.cat.submit(req)
        self.assertTrue(run_one(self.cat, {"demo":Demo()}))
        self.assertEqual(self.cat.jobs(jid)[0]["state"], "done")
        self.assertEqual(self.cat.jobs(jid)[0]["request"]["frame"],frame)

    def test_every_preset_and_custom(self):
        for frame in ("1t","1m","1d"):
            self.demo(frame)
        for frame in PRESETS+FAST+["13m","17s","9h","77t","2M"]:
            with self.subTest(frame=frame):
                self.assertTrue(self.history(frame,limit=2))

    def test_dst_ohlcv(self):
        self.demo("15m",3)
        a = self.history("15m",days=3)
        self.assertEqual(len(a),52)
        self.assertEqual((a[0]["event_at"].hour,a[26]["event_at"].hour),(14,13))
        raw = self.history("1m")[:15]
        self.assertEqual(a[0]["open"],raw[0]["open"])
        self.assertEqual(a[0]["close"],raw[-1]["close"])
        self.assertEqual(a[0]["low"],min(x["low"] for x in raw))
        self.assertEqual(a[0]["high"],max(x["high"] for x in raw))
        self.assertEqual(a[0]["volume"],sum(x["volume"] for x in raw))
        self.assertEqual(self.history("1h")[-1]["available_at"].hour,21)

    def test_direct_quarter_hour(self):
        for source,adapter in [("schwab",Schwab),("alpaca",Alpaca)]:
            def response(r):
                if source=="alpaca":
                    self.assertEqual(r.url.params["timeframe"],"15Min")
                    return httpx.Response(200,json={"bars":{"SPY":[dict(t="2025-03-07T14:30:00Z",
                                                                         o=10,h=11,l=9,c=11,v=10)]}})
                self.assertEqual(r.url.params["frequency"],"15")
                self.assertEqual(r.url.params["frequencyType"],"minute")
                return httpx.Response(200,json={"symbol":"SPY","candles":[dict(datetime=1741357800000,
                                                                 open=10,high=11,low=9,close=11,volume=10)]})
            with httpx.Client(transport=httpx.MockTransport(response)) as c:
                req = next(intervals(self.request("15m",source)))
                self.assertEqual(req.frame,"15m")
                item = adapter(c,{"test":"ok"}).fetch(req)[0]
                self.assertEqual(item.available_at-item.event_at,timedelta(minutes=15))
                self.store.publish(req,[item])
                self.assertEqual(len(self.history("15m",source)),1)
                self.assertEqual(self.history("1m",source),[])

    def test_trade_pages_and_collisions(self):
        def response(r):
            self.assertEqual(r.url.path,"/v2/stocks/trades")
            self.assertEqual(r.url.params["feed"],"iex")
            second = bool(r.url.params.get("page_token"))
            trades = [dict(t="2025-03-07T14:30:00.12345678"+str(i//2)+"Z", i=i,x="V",
                           p=10+i,s=3,c=["@"]) for i in ([1,2,3] if second else [0,1])]
            return httpx.Response(200,json={"trades":{"SPY":trades},
                                           "next_page_token":None if second else "next"})
        with httpx.Client(transport=httpx.MockTransport(response)) as c:
            for added in [4,0]:
                jid = self.cat.submit(self.request("1t","alpaca"))
                run_one(self.cat,{"alpaca":Alpaca(c,{"test":"ok"})})
                self.assertEqual(self.cat.jobs(jid)[0]["added"],added)
        a = self.history("1t","alpaca",tail=True,limit=2)
        self.assertEqual([x["trade_id"] for x in a],["2","3"])
        self.assertTrue(a[0]["event_at"].endswith("123456781Z"))
        a = self.history("1t","alpaca",tail=True,limit=2,offset=2)
        self.assertEqual([x["trade_id"] for x in a],["0","1"])
        self.assertEqual(len(self.history("2t","alpaca")),2)
        self.assertEqual(len(self.history("3t","alpaca")),1)
        row = self.history("1s","alpaca")[0]
        self.assertEqual((row["open"],row["close"],row["volume"]),(10,13,12))

    def test_failed_trade_page(self):
        def response(r):
            return httpx.Response(200,json={"trades":{},"next_page_token":"loop"})
        with httpx.Client(transport=httpx.MockTransport(response)) as c:
            with self.assertRaises(ProviderError):
                list(Alpaca(c,{"test":"ok"}).trade_pages(self.request("1t","alpaca")))

    def test_validation_and_api(self):
        for frame in ("0t","1.5h","60s","100001t","25h","1q","7","1m;"):
            with self.assertRaises(ValidationError):
                self.request(frame)
        for frame in ("1t","30s"):
            with self.assertRaises(ValidationError):
                self.request(frame,"schwab")
        with TestClient(create_app(self.cat.root,background=False),base_url="http://localhost") as c:
            self.assertIn("1t",c.get("/v1/providers").json()["alpaca"]["supports"])
            params=dict(symbol="SPY",source="schwab",start=self.day,end=self.day,frame="1t")
            self.assertEqual(c.get("/v1/bars",params=params).status_code,422)
            self.demo("1t")
            params.update(source="demo",limit=2,tail="true")
            rows=c.get("/v1/bars",params=params).json()["rows"]
            self.assertEqual(rows[-1]["trade_id"],"2339")

    def test_reject_unknown_demo_and_mark_empty(self):
        with TestClient(create_app(self.cat.root,background=False),base_url="http://localhost") as c:
            bad = self.request("1d").model_dump(mode="json")
            bad["symbol"]="BADXYZ123"
            self.assertEqual(c.post("/v1/jobs",json=bad).status_code,422)
            self.assertFalse(self.cat.jobs())
            with self.assertRaises(ProviderError):
                Demo().fetch(Request(**bad))
            bad["source"]="alpaca"
            jid=self.cat.submit(Request(**bad))
            self.assertEqual(self.cat.instruments(),[])
            def empty(r):
                return httpx.Response(200,json={"bars":{}})
            with httpx.Client(transport=httpx.MockTransport(empty)) as client:
                run_one(self.cat,{"alpaca":Alpaca(client,{"test":"ok"})})
            self.assertEqual(self.cat.jobs(jid)[0]["state"],"no_data")
            self.assertFalse(self.cat.instruments())
            def invalid(r):
                return httpx.Response(400,json={"message":"invalid symbol"})
            with httpx.Client(transport=httpx.MockTransport(invalid)) as client:
                with self.assertRaisesRegex(ProviderError,"did not recognize"):
                    Alpaca(client,{"test":"ok"}).fetch(Request(**bad))

    def test_tail_and_reverse_paging_above_twenty_thousand(self):
        self.demo("1t",14)
        full = self.history("1t",days=14,limit=30000)
        self.assertGreater(len(full),20000)
        for offset in (0,150,2300,20250):
            part=self.history("1t",days=14,limit=150,offset=offset,tail=True)
            self.assertEqual(part,full[len(full)-150-offset:len(full)-offset])
