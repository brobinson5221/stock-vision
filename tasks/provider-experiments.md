# Intraday provider comparison

Use yfinance as the live fetcher for the private intraday pilot. Use Alpaca SIP
as the delayed consolidated reference for comparing the same completed bars.

| Probe | Evidence to collect |
| --- | --- |
| `codex/test/alpaca-feed` | Historical SIP bars requested in batches. Record actual calls, eligible symbols, and age of completed bars. |
| `scripts/probe_yfinance.py` | Request one completed Yahoo Finance minute for each symbol. Record closes, missing symbols, and when the result was received. |

Run during comparable U.S. market hours, starting with the same small symbol
set before scaling to the fixed 500-stock manifest. Compare coverage, actual
market data age, upstream request counts, errors, fees, and display rights.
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

To compare with SIP, match symbols and exact minute boundaries, then compare
closes and missing rows. To measure arrival delay, poll for the same bar and
keep its first successful `observed_at` for each symbol. This timestamp measures
when the probe received the result. It includes the time to fetch the symbol
list. One library call can make multiple upstream requests.

## Deployment

Follow the [Render and Vercel deployment plan](deployment-plan.md) for the
public sample demo and frontend PR previews. Run the provider experiments
privately and keep the public deployments on synthetic data during the pilot.
