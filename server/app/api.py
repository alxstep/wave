import asyncio
import logging
import os
from contextlib import asynccontextmanager, suppress
from datetime import date
from typing import Literal

from fastapi import FastAPI, HTTPException, Query, Request as HTTPRequest, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse
from pydantic import AwareDatetime
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .alpaca_auth import AlpacaSession
from .catalog import Catalog
from .cache import plan
from .domain import DEMO_SYMBOLS, now, Frame, Model, Request, Source, Symbol
from .storage import DataService
from .frames import supported, base_frame, LIMITS
from .worker import Supervisor
from .schwab_auth import SchwabSession, mount


class Removal(Model):
    source: Source
    symbol: Symbol
    kind: Literal["bars","chain"]
    frame: Frame | Literal[""]
    revision: int


class Register(Model):
    symbol: Symbol


def same_origin(headers):
    origin = headers.get("origin")
    return origin is None or origin == "http://" + headers.get("host", "")


def create_app(root=None, *, background=True):
    from .locations import resolve_data
    from pathlib import Path
    cat = Catalog(root or resolve_data(Path(__file__).resolve().parents[1]))
    data = DataService(cat)
    session = SchwabSession(cat.root)
    alpaca = AlpacaSession(cat.root)
    supervisor = Supervisor(cat.root, session, alpaca)

    async def monitor():
        while True:
            await asyncio.sleep(3)
            if not supervisor.process.is_alive():
                logging.warning("Market data worker stopped. Restarting.")
                supervisor.process.join()
                supervisor.launch()

    @asynccontextmanager
    async def lifespan(api):
        if not background:
            yield
            return
        supervisor.launch()
        task = asyncio.create_task(monitor())
        try:
            yield
        finally:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task
            await asyncio.to_thread(supervisor.close)

    api = FastAPI(title="Wave · Market Data", version="0.4.0", lifespan=lifespan,
                  description="Local market data. No trading. Dates use America/New_York.")
    mount(api, session)
    mount(api, alpaca, "alpaca")
    api.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"])

    @api.middleware("http")
    async def local_only(request: HTTPRequest, call_next):
        if not same_origin(request.headers):
            return JSONResponse({"detail": "Only same-origin clients allowed"}, 403)
        return await call_next(request)

    @api.get("/")
    def index():
        return {"service": "Wave Market Data", "docs": "/docs", "health": "/health",
                "trading": False, "api": "/openapi.json"}

    @api.get("/health")
    def health():
        with cat.db() as c:
            stats = c.execute("""SELECT COUNT(*) AS batches,coalesce(sum(n),0) AS stored_rows
                                 FROM files""").fetchone()
        return {"worker_ready": supervisor.healthy(), "trading": False, **dict(stats)}

    def check_symbol(source, symbol):
        if source == "demo" and symbol not in DEMO_SYMBOLS:
            raise HTTPException(422, f"{symbol} отсутствует в учебном наборе. Выберите тикер из списка демо.")

    @api.get("/v1/providers")
    def sources():
        return {"demo": {"synthetic": True, "symbols":DEMO_SYMBOLS, "supports": supported("demo"), "intervals": LIMITS},
                "schwab": {"credentials_present": session.status()["connected"],
                           "supports": supported("schwab"), "intervals": LIMITS},
                "alpaca": {"credentials_present": alpaca.status()["connected"],
                           "settings": True, "feed": "iex", "supports": supported("alpaca"), "intervals": LIMITS}}

    @api.post("/v1/instruments")
    def register(body: Register):
        return {"id": cat.add_symbol(body.symbol), "symbol": body.symbol}

    @api.get("/v1/instruments")
    def instruments(symbol: Symbol | None = None, kind: Literal["equity", "option"] = "equity",
                    limit: int = Query(100, ge=1, le=1000), offset: int = Query(0, ge=0)):
        return cat.instruments(symbol, kind, limit, offset)

    @api.get("/v1/storage")
    def inventory():
        return data.inventory()

    @api.post("/v1/storage/delete")
    def remove(spec: Removal, request: HTTPRequest):
        if request.headers.get("x-volna-ui")!="1" or request.url.query:
            raise HTTPException(403,"Удаление доступно в интерфейсе Wave.")
        try:
            return data.remove_series(spec)
        except ValueError as exc:
            raise HTTPException(409,str(exc)) from None

    @api.post("/v1/jobs", status_code=202)
    def submit(body: Request):
        check_symbol(body.source,body.symbol)
        if body.kind=="bars" and not plan(cat,body)[0]:
            return {"id":cat.submit(body,offline=True)}
        if body.source == "schwab" and not session.status()["connected"]:
            raise HTTPException(409, "Подключите Schwab в настройках Wave.")
        if body.source == "alpaca" and not alpaca.status()["connected"]:
            raise HTTPException(409, "Подключите Alpaca в настройках Wave.")
        return {"id": cat.submit(body)}

    @api.get("/v1/jobs")
    def jobs():
        return cat.jobs()

    @api.get("/v1/jobs/{jid}")
    def job(jid: str):
        rows = cat.jobs(jid)
        if not rows:
            raise HTTPException(404, "Unknown job")
        return rows[0]

    @api.delete("/v1/jobs/{jid}")
    def cancel(jid: str):
        if not cat.cancel(jid):
            raise HTTPException(409, "Job not active")
        return {"state": "cancelled"}

    @api.get("/v1/bars")
    def bars(source: Source, symbol: Symbol, frame: Frame, start: date, end: date,
             as_of: AwareDatetime | None = None, limit: int = Query(1000, ge=1, le=20000),
             offset: int = Query(0, ge=0), tail: bool = False):
        if start > end:
            raise HTTPException(422, "Invalid range")
        try:
            base = base_frame(source, frame)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from None
        check_symbol(source, symbol)
        snapshot = as_of or now()
        used=set()
        rows=data.history(source, symbol, frame, start, end, snapshot, limit, offset, tail, used_frames=used)
        return {"source": source, "symbol": symbol, "frame": frame,
                "base_frame":next(iter(used),base) if len(used)<=1 else None,
                "base_frames":sorted(used), "snapshot":snapshot,
                "synthetic": source == "demo", "rows":rows}

    @api.get("/v1/gaps")
    def gaps(source: Source, symbol: Symbol, start: date, end: date):
        """Candidate gaps between observed US regular-session minute bars."""
        if start > end:
            raise HTTPException(422, "Invalid range")
        return {"source": source, "symbol": symbol,
                "candidates": data.gaps(source, symbol, start, end)}

    @api.get("/v1/chain")
    def chain(source: Source, symbol: Symbol, as_of: AwareDatetime | None = None):
        check_symbol(source, symbol)
        return {"source": source, "symbol": symbol, "synthetic": source == "demo",
                "rows": data.chain(source, symbol, as_of)}

    @api.get("/v1/events")
    def events(after: int = Query(0, ge=0)):
        return cat.events(after)

    @api.websocket("/v1/events/ws")
    async def stream(ws: WebSocket, after: int = Query(0, ge=0)):
        if not same_origin(ws.headers):
            await ws.close(code=1008)
            return
        await ws.accept()
        try:
            while True:
                batch = await asyncio.to_thread(cat.events, after)
                for event in batch:
                    await ws.send_json(event)
                    after = event["seq"]
                if len(batch) < 100:
                    try:
                        message = await asyncio.wait_for(ws.receive(), 0.35)
                        if message["type"] == "websocket.disconnect":
                            return
                    except TimeoutError:
                        pass
        except WebSocketDisconnect:
            return

    return api
