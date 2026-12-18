# Testing Wave 1.5.0

## Models and API

Use Node.js 22.18+ or 24 for development. Run the following from the project root after the server launch script has installed its virtual environment.

```bash
(cd client && npm ci && npm test && npm run build)
(cd server && .venv/bin/python -m unittest discover -v)
```

Client checks cover pricing, risk, simulated execution, chronology, CSV, indicators, cached job results and localization. Server tests use temporary directories and simulated provider responses. They cover imports, partial coverage, aggregation, history paging, deletion and credential storage.

## Browser tests

Use a separate Linux test environment with ports 8765 and 8770 free. Create the environment below in the project root. These dependencies are only needed for testing.

```bash
python3.12 -m venv .qa
.qa/bin/python -m pip install -r server/requirements.txt playwright
.qa/bin/python -m playwright install chromium
.qa/bin/python qa/browser.py
```

Set CHROMIUM_PATH to use an existing Chromium executable. The script launches a temporary demo server and client. It checks WebSocket events, strategy workflows, paper trading, historical replay, report dates, both ML modes, CSV export, jobs, themes and mobile width. It also verifies English on a fresh Russian-locale browser, tests the language selector in both directions and confirms persistence across reloads. Screenshots and run.log remain in the working directory.

## Upgrade from Volna 1.3.1

Run `.qa/bin/python qa/upgrade.py /path/to/Volna-v1.3.1.zip` with a trusted original archive. The test executes that release in a temporary folder, creates 780 synthetic minute bars, imports them and checks local aggregation, both panning limits, CSV, indicators and deletion. It leaves the source archive intact.

Tests use simulated data and mocked providers. They do not validate live broker accounts or production load.
