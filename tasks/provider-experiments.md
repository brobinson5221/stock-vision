# Private intraday providers

## Fetch personal market data with Public

Run the collector locally during regular U.S. market hours.

```sh
uv run --locked python scripts/public_bars.py AAPL MSFT
```

Paste your Public.com secret key into the hidden prompt. The
[official Python SDK](https://public.com/api/docs/sdks-and-tools) exchanges it
for an access token and keeps the token in memory. Keep the key in your
password manager. For an unattended run, inject `PUBLIC_SECRET_KEY` into the
local process from your password manager.

For a larger universe, pass `"@C:/path/to/symbols.txt"` with one symbol per
line. Each run prints a JSON snapshot with a cutoff and per-symbol timestamps.
A missing completed bar is represented by `null`. Requests are paced below
four per second, including authentication and SDK retries. A rate-limit
response stops the run. Save private results outside the checkout or under the ignored
`.stock-vision-private/` directory. GitHub Actions uses offline fixtures.

## Earlier Yahoo experiment

The [Yahoo probe](../scripts/probe_yfinance.py)
records closing prices, missing symbols, and when the result was received.

Run during regular U.S. market hours, starting with the fixed 15-symbol sample
before scaling to the 500-stock manifest. Record coverage, actual market data
age, upstream request counts where observable, errors, and display rights.
Keep missing prices explicit. Run provider checks privately and keep keys and
real market payloads outside Git. Use fixture checks in the existing CI suites.

## Run the private Yahoo probe

Confirm that your use is covered by [Yahoo's terms](https://legal.yahoo.com/us/en/yahoo/terms/otos/index.html)
before collecting data. Run the probe from the repository root during U.S.
market hours. Its dependencies are installed separately from the app.

```sh
uv run scripts/probe_yfinance.py AAPL MSFT NVDA CHCO GFF ABM TNC BRC CWT MWA AIT FSS WOR UFPI MLKN
```

The probe requests the latest completed one-minute U.S. regular-session bar.
Pass `--bar-end` with a timezone-aware ISO timestamp to repeat a specific
minute, within yfinance's available intraday history. A response with no valid
closes exits with status 1. Missing symbols stay in the `missing` array.

To measure arrival delay, poll for the same bar and keep its first successful
`observed_at` for each symbol. This timestamp includes the time to fetch the
symbol list. One library call can make multiple upstream requests. Record
price accuracy against an independent feed as unverified for this phase.

## Deployment

Follow the [Render and Vercel deployment plan](deployment-plan.md) for the
public sample demo and frontend PR previews. Run the provider experiments
privately and keep the public deployments on synthetic data during the pilot.
