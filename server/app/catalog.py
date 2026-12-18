"""SQLite owns the catalog and work queue. Events commit with state changes."""
import json
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path
from uuid import uuid4

from . import cache
from .domain import Request, instrument_id, now

SCHEMA = """
CREATE TABLE IF NOT EXISTS instruments(
 id TEXT PRIMARY KEY, symbol TEXT, kind TEXT, underlying_id TEXT, attributes TEXT);
CREATE INDEX IF NOT EXISTS symbols ON instruments(symbol,kind);
CREATE TABLE IF NOT EXISTS aliases(
 source TEXT, ticker TEXT, id TEXT, PRIMARY KEY(source,ticker,id));
CREATE TABLE IF NOT EXISTS files(
 seq INTEGER PRIMARY KEY, path TEXT UNIQUE, source TEXT, symbol TEXT, kind TEXT,
 frame TEXT, first_day TEXT, last_day TEXT, received TEXT, n INTEGER);
CREATE INDEX IF NOT EXISTS lookup ON files(source,symbol,kind,frame,first_day,last_day);
CREATE TABLE IF NOT EXISTS jobs(
 id TEXT PRIMARY KEY, request TEXT, state TEXT, due REAL, added INTEGER DEFAULT 0,
 fetched INTEGER DEFAULT 0, skipped INTEGER DEFAULT 0, chunks INTEGER DEFAULT 0,
 runs INTEGER DEFAULT 0, error TEXT, updated TEXT);
CREATE INDEX IF NOT EXISTS due ON jobs(state,due);
CREATE TABLE IF NOT EXISTS events(
 seq INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, topic TEXT, payload TEXT);
"""


class Catalog:
    def __init__(self, root):
        self.root = Path(root).resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        with self.db() as c:
            c.execute("PRAGMA journal_mode=WAL")
            c.executescript(SCHEMA+cache.SCHEMA)
        with self.db(True) as c:
            cache.migrate(c)

    @contextmanager
    def db(self, write=False):
        c = sqlite3.connect(self.root / "catalog.sqlite3", timeout=10)
        c.row_factory = sqlite3.Row
        try:
            with c:
                if write:
                    c.execute("BEGIN IMMEDIATE")
                yield c
        finally:
            c.close()

    @staticmethod
    def emit(c, topic, **data):
        c.execute("INSERT INTO events(at,topic,payload) VALUES(?,?,?)",
                  (now().isoformat(), topic, json.dumps(data)))

    def events(self, after, limit=100):
        with self.db() as c:
            return [dict(dict(r), payload=json.loads(r["payload"])) for r in c.execute(
                "SELECT * FROM events WHERE seq>? ORDER BY seq LIMIT ?", (after, limit))]

    @staticmethod
    def register(c, symbol):
        uid = instrument_id(symbol)
        c.execute("INSERT OR IGNORE INTO instruments VALUES(?,?, 'equity',NULL,'{}')",
                  (uid, symbol))
        return uid

    def add_symbol(self, symbol):
        with self.db(True) as c:
            return self.register(c, symbol)

    def instruments(self, symbol=None, kind="equity", limit=100, offset=0):
        with self.db() as c:
            return [dict(dict(r), attributes=json.loads(r["attributes"])) for r in c.execute(
                """SELECT * FROM instruments WHERE kind=? AND (? IS NULL OR symbol=?)
                ORDER BY symbol,id LIMIT ? OFFSET ?""", (kind, symbol, symbol, limit, offset))]

    def submit(self, request: Request, offline=False):
        jid = uuid4().hex
        with self.db(True) as c:
            c.execute("""INSERT INTO jobs(id,request,state,due,updated)
                      VALUES(?,?,'queued',?,?)""",
                      (jid, request.model_dump_json(), time.time(), now().isoformat()))
            c.execute("INSERT INTO results(id,offline) VALUES(?,?)",(jid,int(offline)))
            self.emit(c, "job.queued", id=jid)
        return jid

    def jobs(self, jid=None):
        with self.db() as c:
            return [dict(dict(r), request=json.loads(r["request"])) for r in c.execute(
                "SELECT jobs.*,results.output_count,results.local_days FROM jobs LEFT JOIN results USING(id) WHERE (? IS NULL OR jobs.id=?) ORDER BY updated DESC LIMIT 100",
                (jid, jid))]

    def recover(self):
        # Only after acquiring the exclusive worker lock.
        with self.db(True) as c:
            c.execute("UPDATE jobs SET state='queued' WHERE state='running'")
            self.emit(c, "worker.ready", recovered=c.execute("SELECT changes()").fetchone()[0])

    def claim(self, allow_schwab=True):
        with self.db(True) as c:
            r = c.execute("""SELECT id,request FROM jobs
                         WHERE state IN ('queued','scheduled') AND due<=?
                         AND (? OR json_extract(request, '$.source') != 'schwab' OR id IN (SELECT id FROM results WHERE offline=1))
                         ORDER BY due LIMIT 1""", (time.time(), allow_schwab)).fetchone()
            if r:
                c.execute("""UPDATE jobs SET state='running',added=0,fetched=0,skipped=0,
                         chunks=0,error=NULL,updated=? WHERE id=?""", (now().isoformat(), r["id"]))
                self.emit(c, "job.running", id=r["id"])
                return r["id"], Request.model_validate_json(r["request"])

    def progress(self, jid, stats):
        with self.db(True) as c:
            result = c.execute("""UPDATE jobs SET added=added+?,fetched=fetched+?,
                skipped=skipped+?,chunks=chunks+1,updated=? WHERE id=? AND state='running'""",
                (*stats, now().isoformat(), jid))
            return bool(result.rowcount)

    def finish(self, jid, repeat=None, error=None, output=None, cached=0):
        state = "failed" if error else "scheduled" if repeat else "done"
        with self.db(True) as c:
            c.execute("INSERT OR REPLACE INTO results(id,output_count,local_days) VALUES(?,?,?)",(jid,output,cached))
            if state == "done":
                row = c.execute("SELECT fetched, skipped FROM jobs WHERE id=?", (jid,)).fetchone()
                if output==0 or (output is None and row and row["fetched"] <= row["skipped"]):
                    state = "no_data"
            changed = c.execute("""UPDATE jobs SET state=?,due=?,error=?,runs=runs+1,updated=?
                       WHERE id=? AND state='running'""",
                       (state, time.time() + (repeat or 0), error, now().isoformat(), jid))
            if changed.rowcount:
                self.emit(c, "job." + state, id=jid, error=error)

    def cancel(self, jid):
        with self.db(True) as c:
            result = c.execute("""UPDATE jobs SET state='cancelled',updated=? WHERE id=?
                           AND state IN ('running','scheduled','queued')""",
                           (now().isoformat(), jid))
            if result.rowcount:
                self.emit(c, "job.cancelled", id=jid)
            return bool(result.rowcount)

    def files(self, source, symbol, kind, frame="", start="0001", end="9999", as_of=None):
        with self.db() as c:
            return [dict(r) for r in c.execute("""SELECT * FROM files WHERE source=? AND
                symbol=? AND kind=? AND frame=? AND last_day>=? AND first_day<=?
                AND received<=? ORDER BY seq DESC""",
                (source, symbol, kind, frame, start, end, as_of or "9999"))]
