"""Only market-data GETs. No order endpoints, tokens in URLs or credential logging."""
import json
import math
import re
import os
import time
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Protocol

import httpx
from .domain import DEMO_SYMBOLS, Bar, NY, Option, Request, Trade, now


class ProviderError(Exception):
    pass


class Provider(Protocol):
    def fetch(self, req: Request) -> list[Bar] | list[Option]: ...


def midnight(day):
    return datetime.combine(day, datetime.min.time(), NY)


def stamp(ms):
    return datetime.fromtimestamp(int(ms) / 1000, UTC)


def bar(t, frame, o, h, low, c, v):
    if t.tzinfo is None:
        raise ValueError("Missing timezone")
    if frame == "1d":
        day = t.astimezone(NY).date()
        t = midnight(day)
        known = midnight(day + timedelta(days=1))
    else:
        known = t + timedelta(minutes=int(frame[:-1]))
    return Bar(event_at=t.astimezone(UTC), available_at=known.astimezone(UTC),
               open=o, high=h, low=low, close=c, volume=v)


def parse_trade(row):
    # datetime stores microseconds. Keep the three remaining digits separately.
    stamp = row["t"]
    match = re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.(\d{1,9}))?(?:Z|[+-]\d\d:\d\d)", stamp)
    if not match or not isinstance(row["i"], (int,str)):
        raise ProviderError("Invalid trade identity or timestamp")
    ns = int((match[1] or "").ljust(9, "0")[-3:])
    return Trade(event_at=datetime.fromisoformat(stamp), ns=ns,
                 trade_id=str(row["i"]), exchange=row["x"], price=row["p"],
                 size=row["s"], conditions=" ".join(row.get("c") or []))


class Demo:
    def fetch(self, req):
        if req.symbol not in DEMO_SYMBOLS:
            raise ProviderError("Symbol not found in the demo dataset.")
        if req.kind == "chain":
            t = now()
            fri = t.astimezone(NY).date() + timedelta(days=21)
            fri += timedelta(days=(4 - fri.weekday()) % 7)
            result = []
            for strike in range(90, 115, 5):
                for right in ("C", "P"):
                    intrinsic = max((100 - strike) * (1 if right == "C" else -1), 0)
                    bid = Decimal(intrinsic) + Decimal(15 - abs(100 - strike)) / 5
                    result.append(Option(contract=f"{req.symbol}{fri:%y%m%d}{right}{strike*1000:08d}",
                                         expiration=fri, right=right, strike=strike, multiplier=100,
                                         event_at=t, bid=bid, ask=bid + Decimal("0.10")))
            return result
        if req.frame in ("1t", "1m"):
            return self.intraday(req)
        rows = []
        day = req.start
        while day <= req.end:
            n = day.toordinal() + sum(map(ord, req.symbol))
            if day.weekday() < 5:
                p = round(100 + 4 * math.sin(n / 5), 2)
                rows.append(bar(midnight(day), "1d", p, round(p + 2, 2), round(p - 2, 2),
                                round(p + math.sin(n), 2), 100000 + n % 30000))
            day += timedelta(days=1)
        return rows


    def intraday(self, req):
        rows = []
        day = req.start
        while day <= req.end:
            if day.weekday() < 5:
                base = midnight(day) + timedelta(hours=9, minutes=30)
                seed = day.toordinal() + sum(map(ord, req.symbol))
                for minute in range(390):
                    t = base + timedelta(minutes=minute)
                    prices = [round(100+4*math.sin(seed/5)+math.sin((minute*6+i)/125), 2)
                              for i in range(6)]
                    if req.frame == "1m":
                        rows.append(bar(t, "1m", prices[0], max(prices), min(prices), prices[-1], 615))
                    else:
                        for i, price in enumerate(prices):
                            rows.append(Trade(event_at=t+timedelta(seconds=i*10), ns=0,
                                              trade_id=str(minute*6+i), exchange="DEMO",
                                              price=price, size=100+i))
            day += timedelta(days=1)
        return rows


class Remote:
    def __init__(self, client, headers, sleep=time.sleep):
        self.client, self.headers, self.sleep = client, headers, sleep

    def get(self, url, **params):
        if not all(self.headers.values()):
            raise ProviderError("Missing provider credentials")
        for attempt in range(3):
            try:
                r = self.client.get(url, headers=self.headers, params=params)
            except httpx.TransportError:
                if attempt == 2:
                    raise ProviderError("Network error") from None
                self.sleep(2**attempt)
                continue
            if r.status_code == 200:
                return json.loads(r.content, parse_float=Decimal)
            if r.status_code in (400,404,422):
                try:
                    msg = str(r.json()).lower()
                except ValueError:
                    msg = ""
                if any(t in msg for t in ("invalid symbol", "unknown symbol", "symbol not found",
                                           "invalid ticker", "invalid security", "symbol does not exist")):
                    raise ProviderError("The provider did not recognize the symbol.")
            if r.status_code not in (429, 500, 502, 503, 504) or attempt == 2:
                raise ProviderError(f"Provider HTTP {r.status_code}")
            delay = r.headers.get("Retry-After", "")
            if delay.isdigit() and int(delay) > 30:
                raise ProviderError("Rate limited, retry later")
            self.sleep(int(delay) if delay.isdigit() else 2**attempt)


class Alpaca(Remote):
    access = None

    def get(self, url, **params):
        if self.access is None:
            return super().get(url, **params)
        return Remote(self.client, self.access.ask("alpaca"), self.sleep).get(url, **params)

    def trade_pages(self, req):
        args = dict(symbols=req.symbol, feed="iex", sort="asc", limit=10000,
                    start=midnight(req.start).isoformat(),
                    end=(midnight(req.end+timedelta(days=1)).astimezone(UTC)
                         - timedelta(seconds=1)).strftime("%Y-%m-%dT%H:%M:%S.999999999Z"))
        seen = set()
        while True:
            data = self.get("https://data.alpaca.markets/v2/stocks/trades", **args)
            trades = data["trades"] or {}
            if trades and req.symbol not in trades:
                raise ProviderError("The provider returned a different symbol.")
            yield [parse_trade(row) for row in trades.get(req.symbol, [])]
            token = data.get("next_page_token")
            if not token:
                return
            if token in seen:
                raise ProviderError("Repeated pagination token")
            seen.add(token)
            args["page_token"] = token

    def fetch(self, req):
        if req.frame == "1t":
            return [row for page in self.trade_pages(req) for row in page]
        args = dict(symbols=req.symbol, feed="iex", adjustment="raw", limit=10000,
                    timeframe="1Day" if req.frame == "1d" else req.frame[:-1]+"Min",
                    start=midnight(req.start).isoformat(),
                    end=(midnight(req.end + timedelta(days=1)) - timedelta(seconds=1)).isoformat())
        rows, seen = [], set()
        while True:
            data = self.get("https://data.alpaca.markets/v2/stocks/bars", **args)
            series = data["bars"] or {}
            if series and req.symbol not in series:
                raise ProviderError("The provider returned a different symbol.")
            for b in series.get(req.symbol, []):
                rows.append(bar(datetime.fromisoformat(b["t"]), req.frame, b["o"], b["h"],
                                b["l"], b["c"], b["v"]))
            token = data.get("next_page_token")
            if not token:
                return rows
            if token in seen:
                raise ProviderError("Repeated pagination token")
            seen.add(token)
            args["page_token"] = token


class Schwab(Remote):
    access = None

    def get(self, url, **params):
        if self.access is None:
            return super().get(url, **params)
        old = None
        for _ in range(2):
            token = self.access.ask("access", old)
            try:
                return Remote(self.client, {"Authorization":"Bearer "+token}, self.sleep).get(url, **params)
            except ProviderError as exc:
                if str(exc) != "Provider HTTP 401":
                    raise
                old = token
        self.access.ask("reject", old)
        raise ProviderError("Schwab HTTP 401. Sign in again in Settings.")

    base = "https://api.schwabapi.com/marketdata/v1/"

    def fetch(self, req):
        if req.kind == "chain":
            data = self.get(self.base + "chains", symbol=req.symbol, contractType="ALL",
                            strategy="SINGLE", strikeCount=20)
            if data.get("status") == "FAILED" or data["symbol"].upper() != req.symbol:
                raise ProviderError("Invalid chain response")
            rows = []
            for right, name in (("C", "callExpDateMap"), ("P", "putExpDateMap")):
                for exp, strikes in data[name].items():
                    for contracts in strikes.values():
                        for c in contracts:
                            t = c.get("quoteTimeInLong") or c.get("quoteTime")
                            rows.append(Option(
                                contract=c["symbol"], expiration=exp.split(":")[0],
                                strike=c["strikePrice"], right=right, multiplier=c["multiplier"],
                                event_at=stamp(t) if t else None, bid=c.get("bid"), ask=c.get("ask"),
                                adjusted=bool(c.get("nonStandard") or c["multiplier"] != 100),
                                deliverable=c.get("deliverableNote")))
            return rows
        daily = req.frame == "1d"
        data = self.get(self.base + "pricehistory", symbol=req.symbol,
                        periodType="year" if daily else "day", frequency=int(req.frame[:-1]),
                        frequencyType="daily" if daily else "minute",
                        startDate=int(midnight(req.start).timestamp()*1000),
                        endDate=int(midnight(req.end + timedelta(days=1)).timestamp()*1000)-1,
                        needExtendedHoursData="false")
        if data.get("empty") and not data.get("candles"):
            return []
        if data.get("symbol","").upper() != req.symbol:
            raise ProviderError("The provider returned a different symbol.")
        return [bar(stamp(b["datetime"]), req.frame, b["open"], b["high"], b["low"],
                    b["close"], b["volume"]) for b in data["candles"]]


def providers(client):
    token = os.getenv("SCHWAB_ACCESS_TOKEN")
    return {"demo": Demo(),
            "schwab": Schwab(client, {"Authorization": f"Bearer {token}" if token else ""}),
            "alpaca": Alpaca(client, {"APCA-API-KEY-ID": os.getenv("APCA_API_KEY_ID", ""),
                                      "APCA-API-SECRET-KEY": os.getenv("APCA_API_SECRET_KEY", "")})}
