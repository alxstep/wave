# Wave

Wave is a browser-based AI and machine learning tool for options research, backtesting and paper trading. Run it locally on Linux to explore market data, build multi-leg strategies and test how a model would have traded on historical prices.

[Quick start](QUICKSTART.md) · [Alpaca](ALPACA.md) · [Charles Schwab](SCHWAB.md) · [Server API](server/README.md) · [Testing](TESTING.md) · [Release notes](CHANGELOG.md)

## What you can do

- Load historical trades and bars from Alpaca IEX or bars and option chain snapshots from Schwab. Explore the simulator without credentials.
- Compare symbols, scan vertical spreads, inspect implied volatility and model payoff, risk and Greeks.
- Replay bars, backtest moving average signals and manage paper positions.
- Run an online logistic regression model in a browser worker. Compare directional accuracy with an always-up baseline and evaluate probability estimates with the Brier score.
- Reuse local history across compatible timeframes and export data to CSV.

The historical options simulation uses modeled premiums. Wave does not submit broker orders. The ML model runs during a historical simulation and stops when the browser closes.

## Start Wave 1.5.0

The release includes a prebuilt client and Linux data server. In the extracted project directory run `bash server/start.sh`. In a second terminal in the same directory run `bash start.sh`. Open [Wave](http://127.0.0.1:8770/). See the [upgrade instructions](QUICKSTART.md#upgrade-an-existing-installation) before migrating an existing database.

English is the default. Select **Settings → Interface → Language** to switch between English and Russian. The browser remembers your choice. Documentation and server output are in English.

## Project layout

| Path | Purpose |
|---|---|
| client/dist | Prebuilt browser client |
| client/src | React, TypeScript, analysis and ML worker |
| client/src/locales | Optional interface translations |
| client/tests | Model and localization tests |
| bridge.py | Local static file server and API proxy |
| server | Python API, background worker, SQLite catalog and Parquet storage |
| qa | Browser and migration tests |
| LICENSES | Third-party notices and licenses |
