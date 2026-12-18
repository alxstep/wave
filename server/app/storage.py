"""One publisher. Immutable, versioned batches. Readers only see committed paths."""
import os
from contextlib import contextmanager
from datetime import UTC, date
from uuid import uuid4

import duckdb
from .domain import Bar, NY, Option, Trade, instrument_id, now
from .frames import base_frame
from .cache import eligible
from .series import TRADE_SCHEMA, TRADE_LATEST, query

BAR_SCHEMA = """instrument_id VARCHAR, event_at TIMESTAMPTZ, available_at TIMESTAMPTZ,
    open DECIMAL(20,8), high DECIMAL(20,8), low DECIMAL(20,8), close DECIMAL(20,8),
    volume BIGINT, received_at TIMESTAMPTZ"""
CHAIN_SCHEMA = """instrument_id VARCHAR, contract VARCHAR, expiration DATE, "right" VARCHAR,
    strike DECIMAL(20,8), multiplier DECIMAL(20,8), bid DECIMAL(20,8), ask DECIMAL(20,8),
    event_at TIMESTAMPTZ, received_at TIMESTAMPTZ, quality VARCHAR, adjusted BOOLEAN,
    deliverable VARCHAR"""


@contextmanager
def engine():
    with duckdb.connect(":memory:", config={"threads": 2}) as db:
        db.execute("SET TimeZone='UTC'")
        yield db


def records(cursor):
    fields = [d[0] for d in cursor.description]
    return [dict(zip(fields, row)) for row in cursor.fetchall()]


def latest():
    return """SELECT * FROM read_parquet(?)
        QUALIFY row_number() OVER (PARTITION BY event_at ORDER BY received_at DESC)=1"""


class DataService:
    def __init__(self, catalog):
        self.catalog = catalog
        self.root = catalog.root

    def paths(self, files):
        return [str(self.root / r["path"]) for r in files]

    def publish(self, req, items):
        received = now()
        bars = req.kind == "bars"
        ticks = req.frame == "1t"
        uid = instrument_id(req.symbol)
        rows, contracts = {}, []
        for item in items:
            if ticks:
                if not isinstance(item, Trade):
                    raise ValueError("Wrong trade type")
                if not req.start <= item.event_at.astimezone(NY).date() <= req.end or item.event_at > received:
                    continue
                key = (item.event_at, item.ns, item.exchange, item.trade_id)
                values = (uid, item.event_at, item.ns, item.trade_id, item.exchange, item.price,
                          item.size, item.conditions, received)
            elif bars:
                if not isinstance(item, Bar):
                    raise ValueError("Wrong record type")
                day = item.event_at.astimezone(NY).date()
                if not req.start <= day <= req.end or item.available_at > received:
                    continue
                key = item.event_at
                values = (uid, key, item.available_at, item.open, item.high, item.low,
                          item.close, item.volume, received)
            else:
                if not isinstance(item, Option):
                    raise ValueError("Wrong record type")
                key = instrument_id(item.key(req.symbol))
                values = (key, item.contract, item.expiration, item.right, item.strike,
                          item.multiplier, item.bid, item.ask, item.event_at, received,
                          item.quality(received), item.adjusted, item.deliverable)
                attrs = item.model_dump_json(exclude={"contract", "event_at", "bid", "ask"})
                contracts.append((key, item.contract, attrs))
            if key in rows and rows[key] != values:
                raise ValueError("Conflicting duplicates")
            rows[key] = values
        skipped = len(items) - len(rows)
        if not rows:
            return 0, len(items), skipped

        first = last = received.date().isoformat()
        frame = req.frame or ""
        if ticks:
            first = last = req.start.isoformat()
        elif bars:
            first, last = [t.astimezone(NY).date().isoformat() for t in (min(rows), max(rows))]
        rel = f"market/{req.source}/{req.kind}/{uid}/{uuid4().hex}.parquet"
        path = self.root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".part")
        with engine() as db:
            db.execute("CREATE TABLE batch(" + (TRADE_SCHEMA if ticks else BAR_SCHEMA if bars else CHAIN_SCHEMA) + ")")
            marks = ",".join("?" for _ in next(iter(rows.values())))
            if bars:
                cols = list(zip(*rows.values()))
                placeholders = ",".join(["unnest(?)"]*len(cols))
                db.execute(f"INSERT INTO batch SELECT {placeholders}", [list(col) for col in cols])
            else:
                db.executemany(f"INSERT INTO batch VALUES ({marks})", list(rows.values()))
            if bars:
                files = self.catalog.files(req.source, req.symbol, req.kind, frame, first, last)
                if files and ticks:
                    db.execute(f"""DELETE FROM batch b USING ({TRADE_LATEST}) old
                        WHERE b.event_at=old.event_at AND b.ns=old.ns AND b.trade_id=old.trade_id
                        AND b.exchange=old.exchange AND b.price=old.price AND b.size=old.size
                        AND b.conditions=old.conditions""", [self.paths(files)])
                elif files:
                    db.execute(f"""DELETE FROM batch b USING ({latest()}) old
                        WHERE b.event_at=old.event_at AND b.open=old.open AND b.high=old.high
                        AND b.low=old.low AND b.close=old.close AND b.volume=old.volume""",
                               [self.paths(files)])
            n = db.execute("SELECT count(*) FROM batch").fetchone()[0]
            if not n:
                return 0, len(items), skipped
            try:
                db.execute("""COPY (SELECT * FROM batch ORDER BY event_at,instrument_id)
                           TO ? (FORMAT PARQUET, COMPRESSION ZSTD)""", [str(tmp)])
                os.replace(tmp, path)
            finally:
                tmp.unlink(missing_ok=True)
        with self.catalog.db(True) as c:
            self.catalog.register(c, req.symbol)
            c.execute("INSERT OR IGNORE INTO aliases VALUES(?,?,?)", (req.source, req.symbol, uid))
            c.executemany("INSERT OR IGNORE INTO instruments VALUES(?,?,'option',?,?)",
                          [(k, req.symbol, uid, a) for k, _, a in contracts])
            c.executemany("INSERT OR IGNORE INTO aliases VALUES(?,?,?)",
                          [(req.source, ticker, k) for k, ticker, _ in contracts])
            c.execute("""INSERT INTO files(path,source,symbol,kind,frame,first_day,last_day,
                       received,n) VALUES(?,?,?,?,?,?,?,?,?)""",
                      (rel, req.source, req.symbol, req.kind, frame, first, last,
                       received.isoformat(), n))
            self.catalog.emit(c, "data.published", source=req.source, symbol=req.symbol,
                              kind=req.kind, frame=frame, rows=n)
        return n, len(items), skipped

    def history(self, source, symbol, frame, start, end, as_of=None, limit=1000, offset=0, tail=False, count=False, used_frames=None):
        cutoff = as_of.astimezone(UTC).isoformat() if as_of else None
        base_frame(source, frame)
        with self.catalog.db() as c:
            files=[dict(r) for r in c.execute("""SELECT * FROM files WHERE source=? AND
                symbol=? AND kind='bars' AND last_day>=? AND first_day<=?
                AND received<=?""",(source,symbol,start.isoformat(),end.isoformat(),cutoff or "9999"))]
        frames=eligible(source,frame,[r["frame"] for r in files])
        files=[f for f in files if f['frame'] in frames]
        if not files:
            return 0 if count else []
        with engine() as db:
            days = sorted({f["last_day"] for f in files}, reverse=True)
            span = 1 if tail and not count and frame[-1] in "tsmh" else len(days)
            while True:
                cut=days[span-1]
                floor=start if span==len(days) else max(start,date.fromisoformat(cut))
                candidates=[r for r in files if r['last_day']>=cut]
                queries=[]
                params=[]
                for rank,f in enumerate(frames):
                    paths=self.paths([r for r in candidates if r['frame']==f])
                    if not paths:
                        continue
                    sql,order=query(source,frame,latest(),f)
                    queries.append(f"SELECT *,{rank} AS priority FROM ({sql})")
                    params.extend([paths,floor,end])
                combined=" UNION ALL BY NAME ".join(queries)
                # Pick one source resolution per trading day. Never sum a native
                # candle together with a second representation of that candle.
                filtered=f"SELECT * FROM ({combined}) WHERE available_at<=?"
                if len(queries)>1:
                    filtered+="""
                     QUALIFY priority=min(priority) OVER
                     (PARTITION BY timezone('America/New_York',event_at)::DATE)"""
                params.append(as_of or now())
                if count:
                    return db.execute(f"SELECT count(*) FROM ({filtered})",params).fetchone()[0]
                ordering = ",".join(f"{v} DESC" for v in order.split(",")) if tail else order
                rows=records(db.execute(f"{filtered} ORDER BY {ordering} LIMIT ? OFFSET ?",params+[limit,offset]))
                if len(rows)==limit or span==len(days):
                    break
                span=min(len(days),span*2)
        for row in rows:
            rank=row.pop("priority")
            if used_frames is not None:
                used_frames.add(frames[rank])
        if tail:
            rows.reverse()
        if frame.endswith("t"):
            for r in rows:
                for col, sub in (("event_at", "ns"), ("available_at", "end_ns")):
                    t = r[col].astimezone(UTC)
                    r[col] = t.strftime("%Y-%m-%dT%H:%M:%S.%f") + f"{r.get(sub, r['ns']):03d}Z"
        return rows

    def chain(self, source, symbol, as_of=None):
        cutoff = as_of.astimezone(UTC).isoformat() if as_of else None
        files = self.catalog.files(source, symbol, "chain", as_of=cutoff)
        if not files:
            return []
        with engine() as db:
            return records(db.execute("""SELECT * FROM read_parquet(?)
                ORDER BY expiration,strike,"right" """, [self.paths(files[:1])]))

    def gaps(self, source, symbol, start, end):
        """Candidates only. Do not infer holidays, halts or no-trade minutes."""
        files = self.catalog.files(source, symbol, "bars", "1m", start.isoformat(), end.isoformat())
        if not files:
            return []
        with engine() as db:
            return records(db.execute(f"""
                WITH intraday AS (
                   SELECT event_at, timezone('America/New_York',event_at) AS local_ts
                   FROM ({latest()})
                ), compared AS (
                   SELECT event_at, lag(event_at) OVER
                      (PARTITION BY local_ts::DATE ORDER BY event_at) AS prev
                   FROM intraday WHERE local_ts::DATE BETWEEN ? AND ?
                   AND local_ts::TIME >= TIME '09:30' AND local_ts::TIME < TIME '16:00'
                )
                SELECT prev AS before_gap, event_at AS after_gap,
                       date_diff('minute',prev,event_at)-1 AS missing_minutes
                FROM compared WHERE event_at-prev>INTERVAL '1 minute'
                ORDER BY event_at LIMIT 1000""", [self.paths(files), start, end]))

    def inventory(self):
        with self.catalog.db() as db:
            series=records(db.execute("""SELECT source,symbol,kind,frame,min(first_day) AS start,
                max(last_day) AS end,sum(n) AS stored,max(seq) AS revision FROM files
                GROUP BY source,symbol,kind,frame ORDER BY symbol,source,kind,frame"""))
        return {"directory":str(self.root),"series":series}

    def remove_series(self, spec):
        ident=(spec.source,spec.symbol,spec.kind,spec.frame)
        where="source=? AND symbol=? AND kind=? AND frame=?"
        with self.catalog.db(True) as db:
            active=db.execute("""SELECT 1 FROM jobs WHERE state IN ('running','queued','scheduled')
                AND json_extract(request,'$.source')=? AND json_extract(request,'$.symbol')=?
                AND json_extract(request,'$.kind')=? LIMIT 1""",ident[:3]).fetchone()
            if active:
                raise ValueError("Дождитесь завершения или отмените активные задания для этого инструмента.")
            files=db.execute("SELECT seq,path FROM files WHERE "+where,ident).fetchall()
            if not files or max(r["seq"] for r in files)!=spec.revision:
                raise ValueError("Состав данных изменился. Обновите список и повторите удаление.")
            paths=[self.root/r["path"] for r in files]
            prefix=self.root/"market"/spec.source/spec.kind/instrument_id(spec.symbol)
            if any(p.resolve().parent!=prefix or p.suffix!=".parquet" for p in paths):
                raise ValueError("Путь за пределами хранилища.")
            db.execute("DELETE FROM files WHERE "+where,ident)
            db.execute("DELETE FROM coverage WHERE source=? AND symbol=? AND frame=?",
                       (spec.source,spec.symbol,spec.frame))
            db.execute("""UPDATE jobs SET state='removed' WHERE state IN ('done','no_data')
                 AND json_extract(request,'$.source')=? AND json_extract(request,'$.symbol')=?
                 AND json_extract(request,'$.kind')=? AND NOT EXISTS(
                 SELECT 1 FROM files WHERE source=? AND symbol=? AND kind=?)""",ident[:3]*2)
            self.catalog.emit(db,"data.removed",symbol=spec.symbol,source=spec.source,
                              kind=spec.kind,frame=spec.frame)
        pending=0
        for p in paths:
            try:
                p.unlink(missing_ok=True)
            except OSError:
                pending+=1
        return {"files":len(paths),"unlinked_failed":pending}
