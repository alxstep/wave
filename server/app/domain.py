"""Provider-independent contracts. All stored instants are UTC."""
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Annotated, Literal
from uuid import NAMESPACE_URL, uuid5
from zoneinfo import ZoneInfo

from pydantic import (AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints,
                      model_validator)

from .frames import Frame, base_frame

DEMO_SYMBOLS = ("SPY","QQQ","AAPL","NVDA","MSFT","TSLA","AMD","ABBV","NFLX","AMZN","META","GOOGL")
NY = ZoneInfo("America/New_York")
Symbol = Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True,
                                         pattern=r"^[A-Za-z0-9$][A-Za-z0-9.$_-]{0,23}$")]
Source = Literal["demo", "alpaca", "schwab"]
Price = Annotated[Decimal, Field(ge=0, max_digits=20, decimal_places=8)]
PositivePrice = Annotated[Price, Field(gt=0)]


def now():
    return datetime.now(UTC)


def instrument_id(key: str) -> str:
    return uuid5(NAMESPACE_URL, "volna:us:" + key).hex


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, allow_inf_nan=False)


class Request(Model):
    source: Source
    symbol: Symbol
    kind: Literal["bars", "chain"]
    frame: Frame | None = None
    start: date | None = None
    end: date | None = None
    repeat_seconds: int | None = Field(default=None, ge=60, le=86400)

    @model_validator(mode="after")
    def consistent(self):
        if self.kind == "chain":
            if self.source == "alpaca" or self.frame or self.start or self.end:
                raise ValueError("Use demo/schwab for a current chain, without frame or dates")
        else:
            if not (self.start and self.end and self.frame) or self.start > self.end:
                raise ValueError("Bars require frame and inclusive start <= end")
            if self.repeat_seconds:
                raise ValueError("Repeat is for snapshots only")
            if self.end > now().astimezone(NY).date():
                raise ValueError("Future date")
            if self.start < date(1900, 1, 1):
                raise ValueError("Invalid start")
            base_frame(self.source, self.frame)
        return self


class Trade(Model):
    event_at: AwareDatetime
    ns: int = Field(ge=0, le=999)
    trade_id: str = Field(min_length=1, max_length=80)
    exchange: str = Field(min_length=1, max_length=16)
    price: PositivePrice
    size: PositivePrice
    conditions: str = Field(max_length=256, default="")


class Bar(Model):
    event_at: AwareDatetime
    available_at: AwareDatetime
    open: PositivePrice
    high: PositivePrice
    low: PositivePrice
    close: PositivePrice
    volume: int = Field(ge=0, le=2**63-1)

    @model_validator(mode="after")
    def valid(self):
        if not self.low <= min(self.open, self.close) <= max(self.open, self.close) <= self.high:
            raise ValueError("Inconsistent OHLC")
        if self.available_at <= self.event_at:
            raise ValueError("Bar cannot be known before its close")
        return self


class Option(Model):
    contract: str = Field(min_length=1, max_length=64)
    expiration: date
    right: Literal["C", "P"]
    strike: PositivePrice
    multiplier: PositivePrice
    bid: Price | None
    ask: Price | None
    event_at: AwareDatetime | None
    adjusted: bool = False
    deliverable: str | None = None

    def key(self, symbol):
        # Standard contracts share an ID across providers. Nonstandard ones
        # keep a separate identity until deliverables have been reconciled.
        suffix = self.contract if self.adjusted else ""
        return "|".join((symbol, self.expiration.isoformat(), self.right,
                         str(self.strike.normalize()), str(self.multiplier.normalize()), suffix))

    def quality(self, received):
        if self.bid is None or self.ask is None or not self.bid or not self.ask:
            return "incomplete"
        if self.bid > self.ask:
            return "crossed"
        if not self.event_at:
            return "unknown_time"
        age = (received - self.event_at).total_seconds()
        return "clock_skew" if age < -5 else "stale" if age > 300 else "ok"


def intervals(req):
    """Bound memory and allow checkpointing of long downloads."""
    if req.kind == "chain":
        yield req
        return
    frame = base_frame(req.source, req.frame)
    req = req.model_copy(update={"frame":frame})
    step = timedelta(days=1 if frame == "1t" else 365 if frame == "1d" else 5)
    start = req.start
    while start <= req.end:
        end = min(start + step - timedelta(days=1), req.end)
        yield req.model_copy(update=dict(start=start, end=end))
        start = end + timedelta(days=1)
