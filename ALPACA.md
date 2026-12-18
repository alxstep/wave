# Connect Alpaca IEX

Use the client and Linux server from the same release. Older server versions may require APCA_API_KEY_ID and APCA_API_SECRET_KEY in their startup environment.

1. Open API Keys in your [Alpaca dashboard](https://app.alpaca.markets/). If you need keys, choose Generate New Keys and save the secret when it appears.
2. In Wave, open [Settings → Data providers → Alpaca IEX](http://127.0.0.1:8770/#settings/alpaca). Enter API Key ID and Secret Key. Keep both private.
3. Choose **Save encrypted credentials on the server** to keep access across restarts. No additional password is required. Otherwise, the keys remain in memory until the server stops. Migrating an older Volna profile requires the previous passphrase once.
4. Select **Verify and connect**. Wave requests daily SPY bars from IEX for the last 14 complete days. After successful verification, choose **Load SPY data**. Adjust the symbol, dates and timeframe, then select **Load**. Open the result when the job completes.
5. **Disconnect** removes the profile from Wave. To revoke keys, use the Alpaca dashboard. If keys remain in the environment and there is no saved profile, the server reads them again at startup.

The adapter receives IEX trades and minute and daily bars for stocks and ETFs. Wave groups trades by count or time. The VIX cash index is unavailable through IEX. For option chains, use [Schwab](SCHWAB.md). Keep Wave private and use an SSH tunnel for a remote server.

[Alpaca market data guide](https://docs.alpaca.markets/us/docs/getting-started-with-alpaca-market-data)
