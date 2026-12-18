"""DuckDB series built on read from immutable minute, trade or daily batches."""
from .frames import base_frame

TRADE_SCHEMA = """instrument_id VARCHAR, event_at TIMESTAMPTZ, ns SMALLINT,
    trade_id VARCHAR, exchange VARCHAR, price DECIMAL(20,8), size DECIMAL(20,8),
    conditions VARCHAR, received_at TIMESTAMPTZ"""

TRADE_LATEST = """SELECT * FROM read_parquet(?)
    QUALIFY row_number() OVER (PARTITION BY event_at,ns,exchange,trade_id
    ORDER BY received_at DESC)=1"""
ORDER = "event_at,ns,exchange,length(trade_id),trade_id"


def query(source, frame, latest, stored=None):
    base = stored or base_frame(source, frame)
    raw = base == "1t"
    n, unit = int(frame[:-1]), frame[-1]
    order = ORDER if raw else "event_at"
    source_sql = TRADE_LATEST if raw else latest
    prefix = f"""WITH history AS (
        SELECT *,timezone('America/New_York',event_at) AS local_ts
        FROM ({source_sql}) WHERE CAST(timezone('America/New_York',event_at) AS DATE)
        BETWEEN ? AND ?)"""
    if frame == base:
        if raw:
            return prefix + """ SELECT * EXCLUDE(local_ts), price AS open, price AS high,
                price AS low, price AS close, size AS volume, event_at AS available_at
                FROM history""", order
        return prefix + " SELECT * EXCLUDE(local_ts) FROM history", order
    if unit == "t":
        group = f"(row_number() OVER(PARTITION BY local_ts::DATE ORDER BY {order})-1)//{n}"
        bucket = "first(event_at ORDER BY " + order + ")"
        close = "max(event_at)"
        extra = f", first(ns ORDER BY {order}) AS ns, last(ns ORDER BY {order}) AS end_ns, grp"
        condition = f"count(*)={n}"
        result_order = "event_at,ns,grp"
    else:
        extra, result_order = "", "event_at"
        if unit in "smh":
            seconds = n * {"s":1,"m":60,"h":3600}[unit]
            # Do not mix pre-market, regular or after-hours candles.
            anchor = """date_trunc('day',local_ts) + CASE
                WHEN local_ts::TIME < TIME '09:30' THEN INTERVAL '0 hour'
                WHEN local_ts::TIME < TIME '16:00' THEN INTERVAL '570 minute'
                ELSE INTERVAL '16 hour' END"""
            group = f"({anchor}) + floor(epoch(local_ts-({anchor}))/{seconds}) * INTERVAL '{seconds} seconds'"
            finish = f"""least(grp + INTERVAL '{seconds} seconds', date_trunc('day',grp) +
                CASE WHEN grp::TIME<TIME '09:30' THEN INTERVAL '570 minute'
                     WHEN grp::TIME<TIME '16:00' THEN INTERVAL '16 hour'
                     ELSE INTERVAL '1 day' END)"""
        else:
            scale = {"d":"day","w":"week","M":"month","y":"year"}[unit]
            origin = "2000-01-03" if unit == "w" else "2000-01-01"
            group = f"time_bucket(INTERVAL '{n} {scale}',local_ts,TIMESTAMP '{origin}')"
            finish = f"grp + INTERVAL '{n} {scale}'"
        bucket = "timezone('America/New_York',grp)"
        close = f"timezone('America/New_York', {finish})"
        condition = "true"
    op,hi,lo,cl,volume = (("price",)*4 + ("size",)) if raw else ("open","high","low","close","volume")
    partition = "local_ts::DATE," if unit == "t" else ""
    return prefix + f""", grouped AS (SELECT *,{group} AS grp FROM history)
        SELECT any_value(instrument_id) AS instrument_id, {bucket} AS event_at,
          {close} AS available_at, first({op} ORDER BY {order}) AS open,
          max({hi}) AS high, min({lo}) AS low, last({cl} ORDER BY {order}) AS close,
          sum({volume}) AS volume, max(received_at) AS received_at, count(*) AS samples{extra}
        FROM grouped GROUP BY {partition}grp HAVING {condition}""", result_order
