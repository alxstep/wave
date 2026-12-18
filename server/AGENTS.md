# Wave Server

This standalone local Python service is the data layer of Wave. The hosted client is separate.

- Run on Linux with Python 3.12. Use ./start.sh to install requirements.txt into .venv and start the server. Run .venv/bin/python -m unittest discover -v and .venv/bin/python examples/demo.py in another terminal. Keep QUICKSTART.md in sync with the launch script.
- app/domain.py defines validated contracts. New sources must implement Provider.fetch in app/providers.py, declare supported requests, retain provenance, and add mock fixtures for failures and pagination. Keep credentials outside responses and logs. app/schwab_auth.py owns the OAuth session. Workers obtain short-lived access via private IPC. Never expose token values over HTTP. No silent fallback to demo.
- app/api.py exposes REST, OpenAPI, and a resumable event WebSocket. app/worker.py runs one market writer. app/catalog.py handles SQLite transactions, jobs and events. app/storage.py alone publishes Parquet files and queries immutable batches via DuckDB.
- Preserve source isolation, timezone-aware instants, decimal precision, revision history, and crash recovery. Never glob the market directory to serve data. Consumers depend on DataService read methods.
- This version runs two processes. CPU research workers and simulated execution are future boundaries. Implement them behind explicit contracts. Keep the historical replay clock separate from real time. Route future paper orders through a risk gate, unique order IDs, and a kill switch. Current code has no order endpoints.
- Next integration work is real provider contract verification, an exchange calendar, and historical options ingestion. Add schema migrations before incompatible catalog changes. Document recovery, retention, and changes to the client API.
