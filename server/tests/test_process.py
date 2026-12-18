import tempfile
import time
import unittest
from pathlib import Path

from app.catalog import Catalog
from app.domain import Request
from app.worker import Supervisor


class ProcessTests(unittest.TestCase):
    def test_abrupt_restart(self):
        with tempfile.TemporaryDirectory() as root:
            cat = Catalog(root)
            req = Request(source="demo", kind="bars", symbol="AAPL",
                          start="2025-02-03", end="2025-02-07", frame="1d")
            jid = cat.submit(req)
            cat.claim()  # simulate an interrupted job on disk
            for attempt in range(2):
                supervisor = Supervisor(Path(root))
                supervisor.launch()
                try:
                    for _ in range(150):
                        if supervisor.healthy() and cat.jobs(jid)[0]["state"] == "done":
                            break
                        time.sleep(.1)
                    self.assertEqual(cat.jobs(jid)[0]["state"], "done")
                    self.assertEqual(cat.jobs(jid)[0]["added"], 5 if not attempt else 0)
                    if not attempt:
                        supervisor.process.kill()
                        supervisor.process.join(5)
                        jid = cat.submit(req)
                finally:
                    if supervisor.process.is_alive():
                        supervisor.close()
