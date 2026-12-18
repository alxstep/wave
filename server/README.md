# Wave market data server 0.4.0

The Linux server collects market data and manages the local catalog for the Wave client. It has no endpoints for broker balances or order submission. API messages and logs use English regardless of the browser language.

## Running the server

From the server directory, run `bash start.sh`. Add `--demo` to queue synthetic examples. See [Linux setup](QUICKSTART.md) and [upgrading an existing installation](../QUICKSTART.md#upgrade-an-existing-installation). The API listens on 127.0.0.1 port 8765. [Swagger](http://127.0.0.1:8765/docs) loads external resources. The [OpenAPI schema](http://127.0.0.1:8765/openapi.json) is available locally.

For manual setup, use the following commands.

```bash
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python start.py --demo
```

Run these checks from the server directory in another terminal.

```bash
.venv/bin/python -m pip check
.venv/bin/python -m unittest discover -v
.venv/bin/python examples/demo.py
```

Unit tests use temporary directories and simulated provider responses. The example script adds synthetic data to the running server. Demo prices are fictional and assume weekdays without exchange holidays.

## Submit a job

In Swagger, open POST /v1/jobs, choose Try it out and submit one of the following JSON bodies.

```json
{"source":"demo","symbol":"SPY","kind":"bars","frame":"1d","start":"2025-03-03","end":"2025-03-14"}
```

```json
{"source":"alpaca","symbol":"AAPL","kind":"bars","frame":"1m","start":"2025-03-03","end":"2025-03-07"}
```

```json
{"source":"schwab","symbol":"SPY","kind":"chain","repeat_seconds":300}
```

Date bounds are inclusive in New York time. Jobs request up to one day of trades, five days of intraday bars or 365 days of daily bars per chunk. Providers may limit historical coverage. HTTP 202 means the job was queued. A one-time request without usable results returns no_data. Completion alone does not establish full coverage.

GET /v1/jobs/{id} returns the job state, chunks, fetched source records, added revisions, skipped rows, local_days covered by existing data and output_count for the requested interval. Identical bars do not increase added. If the result is empty, check symbol, dates and provider.

The repeat_seconds setting schedules another snapshot after the previous run succeeds, including outside market hours. Omit it for a single run. DELETE /v1/jobs/{id} cancels a job or schedule. An in-flight write may finish. Submit a new job after a final failure. On restart the worker recovers unfinished jobs, checks existing coverage and deduplicates records.

## Data providers

Configure [Schwab](../SCHWAB.md) or [Alpaca](../ALPACA.md) under [Data providers](http://127.0.0.1:8770/#settings/providers). Keep credentials out of code, URLs and job requests. GET /v1/providers reports configuration. Verify access with a provider request in Settings.

| Source | Credentials | Data |
|---|---|---|
| demo | None | Synthetic trades, bars and option snapshots for a fixed symbol set |
| schwab | OAuth profile or temporary token | Stock and ETF minute and daily bars, current option chain with strikeCount=20 |
| alpaca | Profile or APCA_API_KEY_ID and APCA_API_SECRET_KEY | IEX trades and unadjusted minute and daily bars for stocks and ETFs |

Schwab refreshes OAuth credentials on demand. Encrypted profiles reopen under the same Linux user. SCHWAB_ACCESS_TOKEN is supported when no saved profile exists. The adapters are tested against simulated responses. Actual availability depends on the provider and account. Wave accumulates option snapshots from the start of collection. It does not import historical option chains from earlier years.

[Schwab Developer Portal](https://developer.schwab.com/products/trader-api--individual) · [Alpaca Historical Bars](https://docs.alpaca.markets/us/reference/stockbars) · [Alpaca Trades](https://docs.alpaca.markets/us/reference/stocktrades-1)

## Reading data

| Endpoint | Purpose |
|---|---|
| POST /v1/instruments | Register a symbol using a JSON body |
| GET /v1/instruments | Filter by symbol, kind (equity or option), limit and offset |
| GET /v1/bars | Supply source, symbol, frame, start and end. Optional as_of, limit, offset and tail |
| GET /v1/chain | Latest snapshot for source and symbol, optionally as_of |
| GET /v1/gaps | Up to 1,000 possible gaps between observed minute bars |
| GET /v1/events | Up to 100 events after the supplied sequence number |
| WS /v1/events/ws?after=0 | Subscribe to queue and publication events. Resume from the last seq |

WebSocket events announce new batches. Read prices over HTTP. Gap detection checks observed minute bars between 09:30 and 16:00 New York time. It cannot detect entirely absent days or gaps at session boundaries. Halts and intervals with no trades may also produce gaps.

For bars, event_at marks the start, available_at estimates the close and received_at records local receipt. Daily bars use the next local midnight as availability time. Open periods are excluded. A timezone-aware as_of such as `2026-12-01T12:00:00Z` selects only revisions already received by that time. Data first imported today will not appear in a query as of yesterday. Earlier provider revisions cannot be reconstructed.

Option quality applies at capture. Flags include incomplete, crossed, unknown_time, clock_skew and stale for quotes older than 300 seconds. Check snapshot time separately when reading historical data. The adjusted flag uses available contract indicators. Complete corporate action history is not available.

## Intervals and paging

Use kind=bars with the same case-sensitive frame in jobs and GET /v1/bars. GET /v1/providers lists presets under supports and custom limits under intervals.

| Example | Range | Input |
|---|---|---|
| 1t, 100t | 1–100,000 trades | Alpaca IEX or synthetic trades |
| 5s | 1–59 seconds | Individual trades |
| 15m | 1–59 minutes | Alpaca native bars or Schwab 1, 5, 10, 15 and 30 minute bars. Other intervals use compatible shorter bars |
| 4h | 1–24 hours | Compatible intraday bars within the session segment |
| 1d, 1w, 1M, 3M, 1y | 1–365 days, 1–52 weeks, 1–12 months, 1–10 years | Daily bars |

Jobs retain the selected interval. Parquet holds source series. The response lists actual inputs in base_frames. With multiple input intervals, base_frame is null. Ticks retain exchange, trade ID and nanosecond precision. Overlapping downloads distinguish trades by timestamp, exchange and ID. Ties use exchange and ID for deterministic ordering. Provider corrections remain possible.

Intraday aggregation separates periods before 09:30, from 09:30 to 16:00 and after 16:00 New York time. There is no full holiday or early closing calendar. Trade groups restart each day. Incomplete groups and empty intervals are skipped. Calendar groups at either end can be partial. Second bars use all received IEX trades and can differ from provider aggregation.

For the latest 150 rows use tail=true and limit=150. For the next page add offset=150 and pass the snapshot timestamp as as_of. Rows within each page are chronological. A response limit does not cap stored history.

## Local history and maintenance

GET /v1/storage returns the directory, date ranges and revisions. POST /v1/storage/delete from the local UI requires source, symbol, kind, frame and revision from one inventory row and the X-Volna-UI header set to 1. This removes all dates and revisions for that series. Active jobs or a changed revision block deletion.

Completed compatible history is reused for the same provider and symbol. Partial coverage triggers requests for missing dates. The server imports coverage from successful legacy jobs. Unfinished jobs, the current New York date and new snapshots may need fresh requests.

The default storage directory is `~/.local/share/wave/data`. See [storage and credentials](../QUICKSTART.md#storage-and-credentials) for overrides and backups. Stop the server before copying the whole directory. Store profiles.key separately. SQLite tracks jobs, events, instruments and published files. DuckDB reads only registered Parquet files. Revisions and events accumulate over time. Monitor disk usage. Do not attach an older server to a newer job queue.

The service accepts local connections and rejects foreign origins. Other local processes can use the API. Do not expose it publicly.
