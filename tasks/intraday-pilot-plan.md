# Hostless collector and private intraday screener plan

Run the Public collector on Hostless so Stock Vision can refresh during U.S.
trading hours with the Windows computer off. Keep the hosted sample demo and
Vercel previews available throughout the rollout. The collector must fit the
card-free allowance and serve a single viewer's growing stock universe.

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
4. Use the official Public Python SDK for completed regular-session one-minute
   bars. The [local Public runbook](provider-experiments.md) remains the baseline
   for comparing a cloud run against the same fixed universe.

## Evidence so far

On December 1, 2026, the standalone Public probe returned the latest
completed bar for 499 of 500 small-cap stocks at the 9:54 a.m. ET cutoff.
All 500 requests returned HTTP 200, and the sweep took 137.56 seconds. The
merged SDK collector subsequently fetched completed bars for AAPL and MSFT
using the saved Windows credential without prompting.

The SDK later returned 499 fresh exact-cutoff bars out of 500 in 163.88
seconds. Two more local sweeps passed on the five-minute cadence. An expanded
local sweep returned 601 fresh exact-cutoff bars out of 604 in 200.28 seconds.
These tests establish a local baseline. The full-session and cloud results,
and independent price accuracy, are still pending.

The Hostless screener and Vercel production API passed hosted sample checks
after [PR #37](https://github.com/brobinson5221/stock-vision/pull/37). The
Hostless account dashboard showed no card and a shared allowance of 0.5 vCPU,
1 GiB RAM, and 512 MiB storage. The sample app uses 0.2 vCPU and 256 MB RAM.

## Automatic pilot universe

Pin the November 27, 2026 iShares IJR holdings for the Windows and Hostless
comparison. The published latest-holdings CSV returned December 2 holdings
when queried for November 27. Use the archived November 27 CSV to generate
the list once and provision it through private Hostless runtime settings.
Each worker run loads that list automatically. [iShares IJR fund page](https://www.ishares.com/us/products/239774/ishares-core-sp-small-cap-etf)

Select U.S. equity rows in CSV order. Trim ticker whitespace, accept
uppercase alphanumerics with at most one internal space, period, or hyphen
between segments, and normalize spaces and periods to hyphens. Keep the first
occurrence of each normalized symbol and take the first 500. Serialize as
UTF-8 with CRLF line endings and a final newline to reproduce the Windows
manifest. The archived CSV reproduced all 500 entries and the recorded
[Windows manifest SHA-256](intraday-pilot-todo.md#task-4--verify-the-local-public-runner).

Pass the verified list to the existing session runner and reuse it for each
sweep in that run. If the list is missing or its count or checksum differs,
stop before contacting Public. Log the source date, count, verification
result, and aggregate sweep results. Keep the symbol list and credential
out of Git, CI, and logs. Evaluate automatic holdings refresh after the fixed
universe passes the hosted session.

## Trial and success criteria

1. Package a standalone Linux job with the locked SDK and the existing
   collector and session runner. Start at 0.1 vCPU and 256 MB RAM with one
   job instance. Together with the demo, this would reserve 0.3 of 0.5 vCPU
   and about half the memory allowance. Check the estimated cost and actual
   account-wide allocation before creating it, then run a hosted synthetic
   trial with no Public credential.
2. Confirm the personal-use setup against Public's terms and place an
   authorized credential in the Hostless job's secret store. Prefer a
   market-data-only credential if Public offers one for the account.
   Verify automatic manifest loading on Hostless before running one live
   500-symbol sweep. Record only aggregate timing, coverage, and failures.
3. Run the existing serial session runner once before the first slot, after
   confirming the exact calendar boundaries. Prove that the Hostless job can
   stay active for the entire session. Count each five-minute slot once and
   record scheduled and actual start times, completion, freshness, errors,
   retries or request counts where observable, and HTTP 429 responses.
4. Once the trial passes, schedule one job per trading session. Resolve the
   market open and close in Eastern time, including daylight saving time,
   holidays, and early closes. Keep a single active job, skip closed days,
   and count missed slots. Support manual pause and a one-session retry.

Count a symbol as fresh when its completed bar ends within five minutes of
the time the sweep finishes. Report exact-cutoff coverage separately. Keep
missing prices explicit, count zero-volume bars with valid closes, and
exclude prior-session bars. A sweep passes with at least 475 fresh symbols
and completion within five minutes. The session passes when at least 95%
of scheduled sweeps pass and there is no sustained throttling. Count failed
and missed sweeps in the denominator.

## Private screener

The personal screener target is the S&P 500. Use a dated constituent list
and record its source, count, and checksum. Resolve provider ticker mapping
and share classes in an offline check, then test collection on that manifest
in a separate hosted trial. Use the verified symbol count to calculate the
95% sweep threshold. Since the December 10 close, recurring collection runs
`@sp500` on the dated private list from
[PR #83](https://github.com/brobinson5221/stock-vision/pull/83). The IJR
`@pilot` command stays available as the rollback.

After the cloud session passes, verify a durable store and an authenticated
app can fit alongside the collector and public demo at $0. Start by pricing
private PostgreSQL in the dashboard and checking minimum allocations.
Benchmark any proposed smaller demo or private app size before relying on
it. If those resources cannot fit, keep the collector in aggregate-only mode
and revisit the deployment design before enabling private prices.

Publish the last validated snapshot atomically after a passing sweep. Preserve
each price's actual bar timestamp. Show missing or stale prices explicitly,
and retain the previous snapshot and its timestamps after a failed sweep.
Reuse the existing screener metadata and keep API reads independent of Public.
Verify that an unauthenticated request and the public Hostless and Vercel
deployments cannot retrieve private snapshots. Keep provider credentials and
raw payloads out of Git, shared CI, and build or public logs.

## Growth and maintenance

### Hosted S&P 500 refresh prerequisites

Deferred. [PR #83](https://github.com/brobinson5221/stock-vision/pull/83)
replaced the hosted refresh with a pinned base list, announced changes in a
private setting, and a checksum pin per effective session. The feed, storage,
and snapshot evidence below stays as background in case a hosted refresh is
needed later.

The offline command landed in [PR #70](https://github.com/brobinson5221/stock-vision/pull/70).
Before scheduling it, verify access to a complete index constituent feed with
an effective date and an independent row count. Check how additions and
removals effective at the next open appear in the feed, and confirm coverage
against the provider's ticker reference. S&P DJI offers constituent data by
subscription. A no-cost dated index feed has yet to be verified. ETF holding
lists may include nonmembers, as the December trial showed.
[S&P DJI data licensing](https://www.spglobal.com/spdji/en/about-us/data-index-licensing/)
· [Trial manifest evidence](provider-experiments.md#prepare-the-sp-500-trial-manifest)

On December 9, the public DataHub CSV returned 503 unique normalized tickers
across 500 distinct SEC CIKs and reproduced the pinned trial's SHA-256.
The upstream refresh job succeeded at 3:12 a.m. ET on December 9, while
DataHub showed December 7 as the last dataset update. Track the job time as
evidence of an upstream check. Keep the dataset update time separate from
the effective trading session. The free dataset draws from Wikipedia, and
its delivery at the effective open is unverified.
[DataHub source and license](https://datahub.io/core/s-and-p-500-companies)
· [December 9 upstream run](https://github.com/datasets/s-and-p-500-companies/actions/runs/48258643132)

Use the December 21 rebalance as a timed verification case. On December 9
the CSV still had both scheduled removals and neither scheduled addition.
Record the candidate at the Friday, December 18 close and again before the
Monday, December 21 open. Expect both additions and neither removal by the
effective open. Preserve the verified list if the timing or membership
differs from the notice. Review the observations before treating DataHub as
an input for recurring collection.
[Official rebalance notice](https://press.spglobal.com/2026-12-04-Cheniere-Energy-and-Roivant-Sciences-Set-to-Join-S-P-500-Others-to-Join-S-P-MidCap-400-and-S-P-SmallCap-600)

On December 9, Hostless showed the current 0.5 vCPU, 1 GiB RAM, and 512 MiB
storage allowance, no card, and no available account-plan selection. The
database review screen quoted USD 0.00 per month for PostgreSQL at 0.2 vCPU,
256 MiB RAM, and 256 MiB storage. The review ended before deployment. The
published Free plan scheduled to launch December 10 has a 0.3 vCPU, 512 MiB
RAM, and 512 MiB storage pool. With the observed demo and worker allocations,
the database would bring the total to 0.5 vCPU and 768 MiB RAM, above both
compute limits of the upcoming Free plan. Recheck the account's transition
date, capacity, and disk eligibility before choosing storage. The previous
billing policy requires a card or positive credit for a worker disk. The
refresh writes a JSON file today. PostgreSQL would require adding and testing
a database-backed storage path.
[Hostless account plans](https://docs.hostless.cloud/billing/account-plans)
· [Hostless disk billing](https://docs.hostless.cloud/billing/costbreakdown#disk-storage-charges)

The December 9 worker-disk form rejected 0.5 GiB and accepted 1 GiB at the
review step, with a USD 0.0986 monthly estimate. The 1 GiB minimum observed
in the form exceeds the upcoming Free plan's entire storage pool. No disk
was created. An external private store is another option if Hostless cannot
fit the current workloads and durable storage.
[Hostless standalone disks](https://docs.hostless.cloud/storage/disks)

On December 9, Supabase quoted USD 0 per month and provisioned a US East test
project that reached `ACTIVE_HEALTHY`. In its private schema, PostgreSQL
rejected an incomplete replacement with a `CHECK` violation. A separate
administrative SQL request reread the original date and checksum for 503
synthetic symbols. The test table has row-level security enabled. The `anon`
and `authenticated` roles lack schema access and table read or write grants.
Confirm the steady-state usage fits the free allowance. Supabase Free can
pause projects after a week of low activity, so availability over holidays
remains open.
[Supabase Free project pausing](https://supabase.com/docs/guides/platform/free-project-pausing)

The [isolated storage probe](provider-experiments.md#verify-the-hosted-membership-storage-probe)
returned the same synthetic count and checksum in two local connections with
certificate and hostname verification using the test reader. The
[December 10 hosted result](provider-experiments.md#december-10-2026-hosted-storage-result)
shows the same checksum on four starts of an isolated worker. Verify the
recurring writer and ongoing free-plan usage before publication.

If a hosted refresh is revived, verify the feed and durable storage first,
then test the pre-market refresh in isolation. Record one successful refresh
and one failed refresh followed by a restart that retrieves the same
last-verified checksum. The recurring `@sp500` job does not depend on this
evidence.

### Other maintenance

- **More symbols.** Replay offline coverage and benchmark the 604-symbol
  universe on Hostless before making the count configurable for regular use.
  Preserve the 95% coverage target and five-minute deadline. At the current
  275 ms request spacing, 1,000 symbols use about 275 seconds before response
  and retry overhead. Measure before increasing the universe again.
- **Price choice.** A local batch quote test returned 604 results in 10.68
  seconds. Of those, 599 had a fresh bid and ask and 557 had a fresh last
  trade. Quote timestamps and completed bar closes have different meanings.
  Consider batch quotes only if bid and ask suit the screener's use case.
- **Verification.** Check a sample of prices against an independent feed with
  the same bar interval and session before relying on the displayed values.
  Record the source and coverage of that comparison.
- **Maintenance.** Recheck the previously reported `cross-spawn` npm advisory
  and scope any dependency fix to its own PR. Retire the old Render demo and
  smoke workflow only after checking direct links and older preview
  dependencies, with user approval for the infrastructure change.

## References

- [Hostless cron jobs](https://docs.hostless.cloud/app/cronjobs)
- [Hostless free limits](https://docs.hostless.cloud/plans/limits)
- [Hostless private networking](https://docs.hostless.cloud/platform/private-networking)
- [Public Individual API terms](https://public.com/disclosures/individual-api-program)
- [NYSE calendar and hours](https://www.nyse.com/trade/hours-calendars)

## Commit and PR boundaries

The recurring evidence, fixed S&P 500 trial, offline refresh, source and
hosting readiness, and the dated-list rollout shipped in separate PRs.
Record the first recurring S&P 500 session in a documentation PR. Follow
with authenticated snapshot access and its tests, then the private screener
UI and Chromium checks, as claimed in draft
[PR #84](https://github.com/brobinson5221/stock-vision/pull/84). Branch from
updated `origin/main` after each merge.
