# Fetch fundamentals from the hosted collector

## Why

The owner's PC task fails when the PC sleeps or its network blocks the database.
The hosted collector is always on and already holds the writer connection.
Approved by the owner on December 16.

## Steps

1. `scripts/publish_fundamentals.py`: move the fetch-and-publish body of `main`
   into one function both callers use. Output stays counts and fixed text only.
2. `scripts/public_session.py`, `run_market_days`: on a trading day, when the
   publisher exists (`@sp500` with the DSN set) and `FINNHUB_API_KEY` is set,
   wait for that day's close, then fetch once, after any weekly report.
   No key means no fetch and no new output. The fetch stops after 30 minutes, so a
   late restart or a throttled provider cannot reach the next open, and ends with
   its own `"fundamentals"` record carrying the date.
3. `Dockerfile.collector`: copy the script (test stage: its test too).
4. Tests for when the fetch runs, when it is skipped, and that its failure does
   not stop the collector.
5. Runbook: set the key in Hostless after 4 PM ET; after one successful hosted
   run, delete the owner's `StockVisionFundamentals` task and clone.

## Edge cases

- Any failure (Finnhub, database, bug) is caught and logged as a fixed record
  without exception text; the next trading day runs as usual.
- The fetch takes about 10 minutes, long before the next open. It has no retry
  that day; the next trading day is the retry, and the page warns after four days.
- A redeploy after the close records nothing new over a `collecting` day (the
  database ignores `start_window_missed` then) and fetches once on start, which
  is also how the first run is checked. A redeploy later that evening fetches again.
- Holidays and weekends: no fetch.
- No migration: the writer role already may run both database functions.

## Done when

- Tests and lint pass, and the collector image builds in CI.
- The first hosted log after the key is set shows `"fundamentals": "published"`
  with that day's date; a price sweep's `publish` record does not count.
