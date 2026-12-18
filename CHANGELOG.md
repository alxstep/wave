# Release notes

## 1.5.0

English is the default interface language. Settings → Interface → Language switches between English and Russian and saves the preference in this browser. Dates, numbers, chart labels, dialogs and accessibility labels follow the selected language. Existing workspace keys stay intact. Documentation, test instructions and server messages use English.

## 1.4.0 · Wave

Server 0.4.0 introduced persistent storage across installations, history import from Volna, compatible series reuse and individual series deletion. Optional credential storage no longer requires a separate passphrase. Jobs report source records and result points separately. The client gained timeframe and range controls, panning limits at both ends of history and an indicator editor. See [Quick start](QUICKSTART.md).

## 1.3.1

The client warns before submitting a VIX cash index request to Alpaca IEX and explains earlier empty results. The bundled 0.3.0 server was unchanged.

## 1.3

Added tick, second, minute, hourly, calendar and custom intervals to downloads. Added paged chart history, a trade tape, symbol checks for demo data and separate handling of empty responses and provider errors. Includes Linux server 0.3.0.

## 1.2

Introduced separate provider, appearance, workspace, pricing and paper account settings. Added Alpaca IEX credential entry, SPY verification and optional encrypted storage on server 0.2.1. Moved chart attribution below the chart.

## 1.1

Added Charles Schwab OAuth with manual callback transfer, temporary token access, encrypted profile storage, unlock and removal, SPY market data verification and on-demand OAuth refresh. Bundled server 0.2.0.

## 1.0

Added watchlist overview, return comparisons, EMA 50, the IV and delta toggle, and CSV exports for bars, option chains, journals, curves and comparisons. Successful jobs could open directly from the server. This release limited calculations to fewer than 20,000 bars to prevent silent truncation. Later releases introduced paging.

Fixed clipped watchlist lines from versions 0.2–0.8 and corrected P&L profiles. The simulator changed its pricing model, so demo premiums may differ. Isolated clock updates from other panels and split charts, React and the client into separate bundles. The ML worker starts on user request.

## 0.8

Added a browser worker for sequential logistic regression, comparison with a constant prediction, Brier scores and threshold-based historical position selection. ATM options use fixed IV. Each run has a separate balance. Model weights update within the run. Execution stops when the browser closes.

## 0.7

Added a 60-day instrument regime and local positioning report imports of up to 5,000 rows. Each market, date and group has one observation. CSV includes market, report date, UTC publication time, group, long, short and open interest. Fields cannot contain embedded commas or quotes. Publication filtering is independent of chart time. The sample is fictional. There is no automatic CFTC connection.

## 0.6

Added bar replay, trend and reversal SMA rules, equity curves, execution logs and modeled 30-day calls. Orders fill at the next open after a signal. Revised data can include subsequent corrections. Buy and hold excludes dividends. Calls use theoretical premiums at the chosen IV and assumed expiration.

## 0.5

Added a browser-local paper portfolio with separate source balances. Enter defined-risk positions from the builder and revalue or close them in Portfolio. Risk reserves are summed without offsets. Pausing entries still allows exits. The simulator uses snapshots without contacting a broker. Use one tab per browser.

## 0.4

Added single-symbol vertical spread scanning, transfer to the builder, lognormal probability and expected value estimates, IV smile, term structure, heatmap and HV20. Results depend on scenario inputs.

## 0.3

Added a single-expiration position builder with 11 templates, side and size controls, IV, five Greeks, scenario P&L and break-even points. The model uses European exercise, a 365-day year, assumed expiration at 20:00 UTC, USD and standard 100-unit contracts. It buys at ask, sells at bid and includes entry fees. The latest close and snapshot can differ in time. Scenarios require an IV solution. [Pricing formula reference](https://www.macroption.com/black-scholes-formula/)

## 0.2

Added Market, bars, volume, SMA 20, a watchlist, chains and API job management. Simulator generated a fictional series and four expirations. Data allowed provider, period and symbol selection and minute gap checks. This release displayed the first 20,000 bars.

## 0.1

Introduced the Linux gateway, server status, WebSocket feed, recent jobs, light and dark themes, movable and resizable panels and browser-saved named layouts.
