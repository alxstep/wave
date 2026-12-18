# Connect Charles Schwab

Open [Settings → Data providers → Charles Schwab](http://127.0.0.1:8770/#settings/schwab). Use the server shipped with Wave. Wave requests market data and has no live order or brokerage account management endpoints.

## Use an existing access token

Select **Existing token**, paste the token without the Bearer prefix and choose **Apply token**. This temporary session lasts until the token expires or the server stops. It cannot refresh automatically. The field accepts an access token only. App Key and App Secret belong in the OAuth form.

## Set up OAuth

1. In the [Schwab Developer Portal](https://developer.schwab.com/products/trader-api--individual), request Trader API — Individual with Market Data Production. Wave does not need Accounts and Trading.
2. Open Dashboard → Apps → Create App. Register `https://127.0.0.1:8182` as the callback URL without a trailing slash. For an existing app, verify the URL and product approval.
3. After approval, open App Details. In Wave, select **OAuth 2.0**. Enter App Key (Client ID) and App Secret (Client Secret). The registered callback must match the Wave field exactly, including port and trailing slash. Use HTTPS on 127.0.0.1 with no additional path. Wave already uses ports 8765 and 8770.
4. To retain access across server restarts, select **Save encrypted profile on the server**. No separate password is required.
5. Select **Start connection**, then **Sign in at Schwab**. Leave Wave open. Sign in and approve access in the new tab. Enter your brokerage login only on the Schwab website.
6. After approval the browser redirects to 127.0.0.1. Wave does not start a listener on 8182, so a connection refusal is expected. Immediately copy the **full address** with Ctrl+L and Ctrl+C. Paste it into **Redirect URL after approval** and select **Finish connecting**. If code or state is missing, restart authorization. Keep the redirect URL private and out of logs.
7. Select **Verify access**. Wave requests daily SPY bars and shows the verification time and bar count. This does not store the bars or verify every data entitlement.

## View prices and options

Choose **Load SPY data**, then **Load**. When the job completes, select its symbol. Change the symbol in Data to request another instrument.

For an option chain, select Schwab, the same symbol, **Options** and **Once** in Data. Choose **Load**, wait for completion and open Market. The result is a current snapshot of the available portion of the chain.

## Manage access

- Wave refreshes OAuth on a data request when Schwab has supplied a valid refresh token. If refresh fails, choose **Reconnect**. Reauthorization may require signing in again.
- **Disconnect** removes the saved Wave profile. Revoke access at Schwab separately. Remove any SCHWAB_ACCESS_TOKEN environment variable to prevent it from taking effect on restart.
- A request already in progress may finish. Cancel recurring jobs separately in Data. Retry failed jobs manually after restoring access.
- The encrypted profile is stored in `.schwab-v1.enc`. Migrating an older Volna profile requires its passphrase once. If you cannot restore the key, delete the profile and reconnect. See [Storage and credentials](QUICKSTART.md#storage-and-credentials).
- Use a private Linux account and a local connection or SSH tunnel. Other processes with local API access can use connected providers. Do not publish the ports.

[Schwab app setup](https://developer.schwab.com/user-guides/apis-and-apps/create-an-app) · [Manual browser redirect reference](https://schwab-py.readthedocs.io/en/latest/auth.html)
