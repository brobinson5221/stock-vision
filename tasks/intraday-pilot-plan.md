# xang1234 refresh pipeline and intraday trial

Reproduce the refresh decisions in xang1234/stock-screener, then test whether
the same approach can keep Stock Vision current during a U.S. trading session.

## What the reference does

The default mode imports verified daily price and weekly reference bundles
from GitHub Releases, then fetches missing or stale symbols through live
providers. The alternative mode bypasses the bundles. The public demo is
a daily static export. The scheduled daily pipeline warms the cache before
running scans and publishing results. In its daily workflow, live means
fetching from a provider on demand. It does not establish sub-day freshness.

See the [operations guide](https://github.com/xang1234/stock-screener/blob/main/docs/OPERATIONS.md),
[cache tasks](https://github.com/xang1234/stock-screener/blob/main/backend/app/tasks/cache_tasks.py),
and [static site guide](https://github.com/xang1234/stock-screener/blob/main/docs/STATIC_SITE.md).

## What to test

1. Inspect a published release manifest and pin the upstream Git revision used
   to trace the importer, freshness checks, fallback, and refresh guard.
2. Replay the same decisions locally using synthetic bundles and a recorded or
   simulated top-up provider. Run cold, warm, partial, and failed refreshes.
   Compare requests and coverage with a full-fetch run. Verify that fresh
   symbols are skipped and failed refreshes preserve the previous snapshot.
3. Replace daily freshness with completed intraday bar freshness. Daily
   bundles can seed history and reference data. They cannot satisfy a missing
   or stale intraday bar. Keep price, reference, and fundamental refreshes on
   separate clocks, with missing market cap and P/E left null initially.
4. Use the official Public Python SDK for the private live pilot. Fetch
   completed regular-session one-minute bars and collect every five minutes.
   Keep the Public secret in Windows Credential Manager and let the SDK
   handle access tokens in memory. Follow the [Public runbook](provider-experiments.md).

## Evidence so far

On December 1, 2026, the standalone Public probe returned the latest
completed bar for 499 of 500 small-cap stocks at the 9:54 a.m. ET cutoff.
All 500 requests returned HTTP 200, and the sweep took 137.56 seconds. The
merged SDK collector subsequently fetched completed bars for AAPL and MSFT
using the saved Windows credential without prompting.

The 500-symbol result used the pre-SDK probe. SDK throughput, bar age at
publication, independently verified prices, and full-session reliability
remain unverified.

## Trial and success criteria

1. Run the SDK collector once against the same fixed 500-symbol small-cap
   universe. Record the list source, selection rule, and checksum so it can
   be reproduced. Keep the list and provider payloads local.
2. If the sweep meets the coverage and time thresholds, repeat on a
   five-minute cadence through one regular U.S. trading session. Use the
   exchange calendar for holidays and early closes. Record scheduled and
   actual start times, completion time, coverage, bar age, errors, request
   counts where observable, retries, and HTTP 429 responses.
3. After the session passes, serve the last validated snapshot through the
   private Stock Vision API with source, timestamps, and freshness metadata.
   Keep refreshes outside request handlers so screener queries make zero
   provider calls.

Count a symbol as fresh when its completed bar ends within five minutes of
the time the sweep finishes. Report exact-cutoff coverage separately. Keep
missing prices explicit, count zero-volume bars with valid closes, and
exclude prior-session bars. A sweep passes with at least 475 fresh symbols
and completion within five minutes. The session passes when at least 95%
of scheduled sweeps pass and there is no sustained throttling. Count failed
and missed sweeps in the denominator.

The fixture’s publication rule currently requires a close for every symbol.
Before wiring up live snapshots, define how unavailable rows appear and test
that a failed refresh preserves the last validated snapshot and its original
timestamps. Reuse the existing offline fixtures in CI. Keep live requests
local to the private pilot. The public deployment serves the synthetic demo.

## Commit and PR boundaries

Use one PR for the plan update, then one PR for the local session runner and
aggregate results. Start private API and UI integration in a separate PR
after the measured session passes. Branch from updated `origin/main` after
each merge. See the [implementation checklist](intraday-pilot-todo.md) for
commit checkpoints and verification.
