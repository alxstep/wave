# Wave 1.5.0 on Linux

The release includes the browser build. To run it, install Python 3.11 or newer with venv, Bash and unzip. The tested Python version is 3.12. The first start requires access to PyPI. On Debian or Ubuntu, install missing packages with `sudo apt install python3 python3-venv unzip`.

## Upgrade an existing installation

1. Stop the old server and client with Ctrl+C. Back up the entire data directory, including hidden files. Keep the previous installation until you verify the new one.
2. Extract Wave into a new directory next to the previous release. Start both components as the same Linux user as before.
3. **From Wave 1.4.0**, start normally with the same data path and environment variables. The existing database opens automatically. No import is needed.
4. **From Volna**, Wave looks for a previous database on first launch, including adjacent directories matching `Volna*/server/data`. If it finds just one, it copies the SQLite catalog and links immutable Parquet files on the same filesystem or copies them across filesystems. The original installation remains available.
5. If the database is elsewhere or several candidates are found, use `bash server/start.sh --import-data /absolute/path/to/server/data` **instead of the normal server command on first launch**. The source must contain catalog.sqlite3. Wave refuses to overwrite an existing database.
6. Open **Data → Saved data**. Verify the path, symbols and dates. Select a symbol to see its history. Use the same browser and site address to keep previous workspace and portfolio settings.

## Launch

From the folder containing the ZIP file, open a terminal and run the following commands. Skip extraction if you already unpacked the release.

```bash
unzip Wave-v1.5.0.zip
cd Wave-v1.5.0
bash server/start.sh
```

The server creates a virtual environment and installs packages from server/requirements.txt. In a second terminal, change to the extracted Wave-v1.5.0 directory and start the client.

```bash
bash start.sh
```

Open [Wave](http://127.0.0.1:8770/). Check that the sidebar shows v1.5.0. Use Ctrl+F5 if the old build is cached. For subsequent starts, run the two launch commands again. Stop both processes with Ctrl+C.

For a remote Linux host, run both processes on the host. From your own computer, run `ssh -N -L 8770:127.0.0.1:8770 user@host` with your own login and host. Keep the tunnel open and use the same browser address. Keep ports 8765 and 8770 private.

## Change the interface language

English is the default even if your browser uses a different language. Open **Settings → Interface → Language** and choose English or Russian. The page automatically reloads at the same settings screen. This preference applies to the current browser and site address. Changing it leaves price history, credentials, custom workspace names and paper positions intact. Server logs, API messages and documentation stay in English.

## Storage and credentials

- The default directory is `~/.local/share/wave/data` or `$XDG_DATA_HOME/wave/data`. New installations reuse this directory.
- WAVE_DATA or the legacy VOLNA_DATA opens the specified directory directly. Use the same absolute path each time. To import into the standard location, run `unset WAVE_DATA VOLNA_DATA` before the first import.
- In Settings, choose [Alpaca IEX](ALPACA.md) or [Schwab](SCHWAB.md). Enable encrypted storage to reconnect after restart. Wave stores the encrypted profile in the data directory and the key separately in `~/.config/wave/profiles.key` or `$XDG_CONFIG_HOME/wave/profiles.key` with mode 600. Anyone with access to both files under your Linux account can access the credentials.
- Migrating a password-protected Volna profile requires its previous passphrase once. If lost, remove the profile and connect again. Quote history remains intact.
- Stop the server before backing up the entire data directory. Store profiles.key separately in a protected location. Do not run two servers against one database.

## Try a chart without API keys

1. In **Data**, select Server demo, SPY, March 3–4, 2025 and 1 min. Choose **Load**. The two synthetic sessions contain 780 one-minute bars.
2. Select SPY in the table. In **Market**, choose 15 min or 1 hr. The server builds 52 or 14 bars from local history. Use Data to request missing dates.
3. Choose **30**, **90**, **180** or **All** in the Bars menu. The default view shows up to 90 bars. Drag right for older prices and left for newer prices. Panning stops at either edge of the available history. Wave fetches history in pages. All requests the whole selected period and can use substantial memory for tick data. CSV exports the loaded window.
4. In **Indicators**, choose a tool, period and color. Blank periods use defaults of 20 bars for SMA, VWMA, Bollinger Bands and Donchian channels, 50 for EMA and 14 for RSI. A blank horizontal line price uses the latest close. Add, edit or remove multiple instances.
5. In the queue, Received and Added count source records. Result counts points in the requested interval. Compatible completed history is reused for the same source. The current New York day, incomplete downloads and fresh option snapshots may be requested again. Calendar intervals use daily bars.
6. In **Saved data**, deleting a source series removes all dates and revisions for that series after confirmation. Charts that rely on it may lose data. Finish or cancel active jobs for the same symbol, source and data type first.

## Limitations

- Simulator uses daily and larger intervals. Select Server demo for intraday examples. Publication dates, daily model results and strike charts use their own axes.
- The WebSocket reports new batches. Prices come from stored data. There is no live tick stream or broker order routing. Check bar and option timestamps independently. Schwab paper entries reject quotes older than five minutes.
- Analysis, preferences and paper accounts are local to the browser. Use one tab for portfolio changes. Revaluation needs the same instrument and source.
- Historical option premiums are modeled using a 365-day year and assumed expiration at 20:00 UTC. Early exercise, broker margin and automatic corporate action adjustments are excluded. Import positioning reports using the CSV template.
- The archive contains no provider credentials. Client scripts load locally. See [Testing](TESTING.md) for development and verification.
