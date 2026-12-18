"""Coverage is recorded only after a complete provider response, including all pages."""
from datetime import date, datetime, timedelta
from .domain import NY, now, Request, intervals
from .frames import base_frame

DAY=timedelta(days=1)
SCHEMA="""
CREATE TABLE IF NOT EXISTS coverage(
 source TEXT, symbol TEXT, frame TEXT, first_day TEXT, last_day TEXT,
 PRIMARY KEY(source,symbol,frame,first_day,last_day));
CREATE TABLE IF NOT EXISTS wave_migrations(name TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS results(id TEXT PRIMARY KEY, output_count INTEGER, local_days INTEGER, offline INTEGER DEFAULT 0);
"""


def eligible(source, target, available):
    """Prefer a native series. Only roll up bars that cannot cross a bucket boundary."""
    if target[-1] in 'ts':
        return ['1t']
    if target[-1] in 'dwMy':
        return ['1d']
    minutes=int(target[:-1])*(60 if target.endswith('h') else 1)
    frames=[f for f in set(available) if f.endswith('m') and f[:-1].isdigit()
            and int(f[:-1])>0 and minutes%int(f[:-1])==0
            and (f==target or 30%int(f[:-1])==0)]
    return sorted(frames,key=lambda x:-int(x[:-1]))


def mark(db, req, last):
    if req.start<=last:
        db.execute("INSERT OR IGNORE INTO coverage VALUES(?,?,?,?,?)",
                   (req.source,req.symbol,req.frame,req.start.isoformat(),last.isoformat()))


def migrate(db):
    if db.execute("SELECT 1 FROM wave_migrations WHERE name='coverage-v1'").fetchone():
        return
    for row in db.execute("SELECT request,updated FROM jobs WHERE state='done' AND fetched>skipped").fetchall():
        try:
            req=Request.model_validate_json(row['request'])
            if req.kind!='bars':
                continue
            base=base_frame(req.source,req.frame)
            last=min(req.end,datetime.fromisoformat(row['updated']).astimezone(NY).date()-DAY)
            found=db.execute("""SELECT 1 FROM files WHERE source=? AND symbol=? AND
                frame=? AND kind='bars' AND last_day>=? AND first_day<=? LIMIT 1""",
                (req.source,req.symbol,base,req.start.isoformat(),last.isoformat())).fetchone()
            if found:
                mark(db,req.model_copy(update={'frame':base}),last)
        except (ValueError,TypeError):
            continue
    db.execute("INSERT INTO wave_migrations VALUES ('coverage-v1')")


def plan(cat,req):
    if req.kind!='bars':
        return [req],0
    with cat.db() as c:
        rows=c.execute("""SELECT frame,first_day,last_day FROM coverage WHERE
               source=? AND symbol=? AND first_day<=? AND last_day>=? ORDER BY first_day""",
               (req.source,req.symbol,req.end.isoformat(),req.start.isoformat())).fetchall()
    usable=eligible(req.source,req.frame,[r['frame'] for r in rows])
    cursor=req.start
    parts=[]
    for r in rows:
        if r['frame'] not in usable:
            continue
        lo,hi=date.fromisoformat(r['first_day']),date.fromisoformat(r['last_day'])
        if lo>cursor:
            parts.extend(intervals(req.model_copy(update={'start':cursor,'end':lo-DAY})))
        cursor=max(cursor,hi+DAY)
        if cursor>req.end:
            break
    if cursor<=req.end:
        parts.extend(intervals(req.model_copy(update={'start':cursor})))
    covered=(req.end-req.start).days+1-sum((p.end-p.start).days+1 for p in parts)
    return parts,covered
