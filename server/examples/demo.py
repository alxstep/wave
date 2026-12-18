"""Drive the real API without credentials. Run alongside start.py."""
import time
import httpx


def run(url="http://127.0.0.1:8765"):
    with httpx.Client(base_url=url, trust_env=False) as client:
        for _ in range(80):
            try:
                if client.get("/health").raise_for_status().json()["worker_ready"]:
                    break
            except httpx.ConnectError:
                pass
            time.sleep(0.25)
        else:
            raise RuntimeError("Start the Volna server first")
        common = dict(symbol="SPY", source="demo")
        dates = dict(start="2025-03-03", end="2025-03-14", frame="1d")
        for kind, params in (("bars", {**common, **dates}), ("chain", common)):
            jid = client.post("/v1/jobs", json=dict(kind=kind, **params)).raise_for_status().json()["id"]
            for _ in range(100):
                job = client.get("/v1/jobs/" + jid).raise_for_status().json()
                if job["state"] == "done":
                    break
                if job["state"] == "failed":
                    raise RuntimeError(job["error"])
                time.sleep(.2)
            else:
                raise TimeoutError(jid)
            result = client.get("/v1/" + kind, params=params).raise_for_status().json()
            assert result["synthetic"] and len(result["rows"]) == 10, result
            print(kind, "rows:", len(result["rows"]), "new:", job["added"])
            print(result["rows"][0])
        print("Volna OK. Synthetic data only. http://127.0.0.1:8765/docs")


if __name__ == "__main__":
    run()
