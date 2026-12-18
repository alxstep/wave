"""Single market-data writer with durable scheduling and crash recovery."""
import logging
import multiprocessing as mp
import fcntl
import signal
import threading
from contextlib import ExitStack, contextmanager

import httpx
from pydantic import ValidationError

from .catalog import Catalog
from .domain import NY, now
from .cache import mark, plan, DAY
from .providers import ProviderError, providers
from .storage import DataService

log = logging.getLogger("volna")


@contextmanager
def writer_lock(root):
    with (root / "worker.lock").open("a+b") as f:
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


def run_one(cat, adapters, stop=None, allow_schwab=True):
    claimed = cat.claim(allow_schwab)
    if not claimed:
        return False
    jid, req = claimed
    store = DataService(cat)
    try:
        parts, cached = plan(cat,req)
        for part in parts:
            if stop and stop.is_set():
                return True  # recovered on next boot
            if cat.jobs(jid)[0]["state"] != "running":
                return True
            adapter = adapters[req.source]
            pages = (adapter.trade_pages(part) if part.frame == "1t" and req.source == "alpaca"
                     else [adapter.fetch(part)])
            usable=0
            for rows in pages:
                if (stop and stop.is_set()) or cat.jobs(jid)[0]["state"] != "running":
                    return True
                stats=store.publish(part,rows)
                usable+=stats[1]-stats[2]
                if not cat.progress(jid, stats):
                    return True
            if part.kind=="bars" and (usable or all((part.start+i*DAY).weekday()>=5
                    for i in range((part.end-part.start).days+1))):
                with cat.db(True) as db:
                    mark(db,part,min(part.end,now().astimezone(NY).date()-DAY))
        output = store.history(req.source,req.symbol,req.frame,req.start,req.end,count=True) if req.kind=="bars" else None
        cat.finish(jid, req.repeat_seconds, output=output, cached=cached)
    except ProviderError as exc:
        cat.finish(jid, error=str(exc))
    except (ValidationError, ValueError, KeyError, TypeError, OverflowError):
        cat.finish(jid, error="Invalid data or inconsistent provider response")
    except Exception as exc:
        log.error("Job %s failed (%s)", jid, type(exc).__name__)
        cat.finish(jid, error="Storage or worker error: " + type(exc).__name__)
    return True


class WorkerAccess:
    """Private IPC to the parent process. No token endpoint is exposed over HTTP."""
    def __init__(self, pipe):
        self.pipe = pipe

    def ask(self, method, rejected=None):
        self.pipe.send((method,rejected))
        # Never leave a stale reply in the channel for the next job.
        if not self.pipe.poll(50):
            raise SystemExit("Provider session service timeout")
        ok, result = self.pipe.recv()
        if not ok:
            raise ProviderError(result)
        return result


def respond(pipe, session, alpaca=None):
    with pipe:
        try:
            while True:
                method, old = pipe.recv()
                try:
                    if method == "alpaca":
                        result = alpaca.credentials()
                    elif method == "reject":
                        session.reject(old)
                        result = None
                    else:
                        result = session.token(old)
                    pipe.send((True, result))
                except ProviderError as exc:
                    pipe.send((False, str(exc)))
                except Exception:
                    pipe.send((False, "Could not retrieve credentials. Check the connection."))
        except (EOFError, OSError):
            return


def serve(root, stop, ready, pipe, allowed):
    # Let the API process handle Ctrl+C and stop this worker via its event.
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    cat = Catalog(root)
    parent = mp.parent_process()
    with writer_lock(cat.root), ExitStack() as stack:
        class LazyClient:
            client = None

            def get(self, *args, **kwargs):
                if self.client is None:
                    self.client = stack.enter_context(httpx.Client(timeout=20, follow_redirects=False))
                return self.client.get(*args, **kwargs)

        cat.recover()
        adapters = providers(LazyClient())
        if pipe is not None:
            adapters["schwab"].access = adapters["alpaca"].access = WorkerAccess(pipe)
        ready.set()
        while not stop.is_set() and (not parent or parent.is_alive()):
            if not run_one(cat, adapters, stop, allowed.is_set()):
                stop.wait(0.25)


class Supervisor:
    def __init__(self, root, session=None, alpaca=None):
        self.alpaca = alpaca
        self.session = session
        self.root = root
        self.ctx = mp.get_context("spawn")
        self.process = None

    def launch(self):
        self.stop, self.ready = self.ctx.Event(), self.ctx.Event()
        self.allowed = allowed = self.ctx.Event()
        child = None
        if self.session:
            parent, child = self.ctx.Pipe()
            self.session.allowed = allowed
            self.session.sync()
            threading.Thread(target=respond, args=(parent,self.session,self.alpaca),daemon=True).start()
        else:
            allowed.set()
        self.process = self.ctx.Process(target=serve, args=(self.root, self.stop, self.ready,child,allowed),
                                        name="volna-market-data", daemon=True)
        self.process.start()
        if child is not None:
            child.close()

    def healthy(self):
        return self.process is not None and self.process.is_alive() and self.ready.is_set()

    def close(self):
        self.stop.set()
        self.process.join(5)
        if self.process.is_alive():
            self.process.terminate()
            self.process.join(3)
