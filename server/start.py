"""Linux entry point for the Wave data server."""


def main():
    import argparse
    import os

    from pathlib import Path
    from app.locations import resolve_data
    import uvicorn
    from app.catalog import Catalog
    from app.domain import Request

    parser = argparse.ArgumentParser(description="Wave local market data server")
    parser.add_argument("--demo", action="store_true", help="Queue synthetic SPY examples")
    parser.add_argument("--import-data",help="Import an existing database into the persistent Wave data directory")
    opts = parser.parse_args()
    root=resolve_data(Path(__file__).parent, opts.import_data)
    os.environ["WAVE_DATA"]=str(root)
    os.environ["VOLNA_DATA"]=str(root)
    print("Wave · Data directory",root,flush=True)
    if opts.demo:
        catalog = Catalog(os.getenv("VOLNA_DATA", "data"))
        catalog.submit(Request(source="demo", symbol="SPY", kind="bars",
                               start="2025-03-03", end="2025-03-14", frame="1d"))
        catalog.submit(Request(source="demo", symbol="SPY", kind="chain"))
        print("Synthetic sample: http://127.0.0.1:8765/v1/chain?source=demo&symbol=SPY")
    print("API: http://127.0.0.1:8765/docs")
    uvicorn.run("app.api:create_app", factory=True, host="127.0.0.1", port=8765,
                workers=1, proxy_headers=False)


if __name__ == "__main__":
    main()
