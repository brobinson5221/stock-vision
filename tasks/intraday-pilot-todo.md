# Hostless collector and private intraday screener checklist

Use commit-message-storyteller on each staged diff. Commit the focused change
and its checks together before moving to the next task.

See the [pinned trace and offline replay results](intraday-upstream-trace.md).

## Task 1 — Trace the reference refresh

- [x] Pin the upstream revision and trace bundle import, freshness checks,
  missing/stale top-up, and publication after refresh validation.
- [x] Identify whether the referenced price path requests daily or sub-day
  bars. Record the manifest format and any limits observed in source.
- [x] Document what is confirmed from code and what still requires a run.

No dependencies beyond the merged plan. Scope is the upstream trace notes.
Commit the findings separately.

## Task 2 — Replay bundle-first versus full fetch

- [x] With a fixed synthetic fixture, verify cold start, valid warm start,
  bad checksum or stale bundle, partial top-up, and failed refresh.
- [x] Verify that warm runs fetch only stale or missing symbols and preserve
  the last good snapshot when a refresh fails.
- [x] Record fixture call counts for both refresh modes.

Depends on Task 1. Scope is a local harness, fixture, and focused pytest
coverage. Run pytest and Ruff before committing.

## Checkpoint after Tasks 1–2

- [x] Record which parts of the reference behavior the replay reproduced.
- [x] Confirm the fixtures run in existing CI. Live coverage and delay are
  tracked in Task 4.

## Task 3 — Test intraday freshness and publication

- [x] Replay a sequence of completed intraday bars and verify that a daily
  bundle does not make an intraday price fresh. Test missing and old bars,
  retry handling, and overlapping refreshes.
- [x] Verify that snapshot publication is atomic, failed refreshes preserve
  data, and multiple screener requests trigger zero provider calls.
- [x] Verify the source, timestamp, and stale label in Chromium using an offline fixture.

Depends on Task 2. Scope includes the refresh harness, source boundary, and
tests. Run pytest, frontend lint/build, and Chromium before committing.

The fixture publishes one complete minute for the whole symbol set. If any
close is missing, the prior snapshot remains available and keeps its original
timestamp. The API recalculates staleness on each read. The snapshot is stored
in memory for the single-process pilot.

## Task 4 — Verify the local Public runner

- [x] Compare the pre-SDK live probe against the 500-stock target. Public
  returned 499 exact-minute bars in 137.56 seconds with zero HTTP 429 responses.
- [x] Verify the SDK collector can authenticate without prompting and retrieve
  completed bars using the saved Windows credential. AAPL and MSFT both passed.
- [x] Run the SDK collector on the same 500 symbols. Report exact-cutoff
  coverage, freshness at completion, elapsed time, and provider failures.
- [x] Add the local session runner with an offline check for cadence, overlap,
  failed sweeps, and report totals. Commit the runner and its checks together.

Depends on Task 3 and the merged SDK collector. Keep live calls out of CI.
Record independent price accuracy as unverified until there is a comparison feed.

On December 1, 2026, the SDK sweep had 499 exact-cutoff and 499 fresh bars out
of 500 at the 1:32 p.m. ET cutoff. It took 163.88 seconds and completed without
a reported provider error. The prior probe selected the first 500 distinct
eligible U.S. equity tickers in the November 27 IJR holdings file. The original
manifest SHA-256 was
`fffd1cd0e36ad642ee575788933490ab98b015fe960d4578c67390e9a5cb47f4`.

## Task 5 — Run the collector image on Hostless

Depends on Task 4 and the merged plan. Use a separate collector image and a
locked collector dependency group. Reuse the existing scripts and test suite.

- [x] Build the Linux image and verify it starts as a non-root user under the
  proposed 0.1 vCPU and 256 MB cap. Run the collector and session tests with
  network access disabled.
- [x] Review the Hostless worker configuration for one instance, a $0 estimate,
  and no payment method. Verify the hosted synthetic result, runtime logs,
  and account usage.
- [x] Commit packaging and offline checks together. Record the hosted
  synthetic result in the same PR. Keep Public calls out of shared CI.

On December 2, 2026, all 18 collector and session tests passed in the Linux
test image with networking disabled at 0.1 vCPU and 256 MB. The runtime smoke
ran as UID 10001 and reported 499 fresh synthetic bars and one missing bar.

The standalone Hostless worker ran `1fcb986` at 12:42 p.m. ET with the same
resource limits. Its log reported `passed: true`, UID 10001, 499 fresh exact-cutoff
bars, and one missing bar. The worker was paused after verification. Billing
showed $0.00 with no dated charges posted. The earlier cron trial produced no
run record. Full-session uptime and live coverage remain Task 6 checks.

## Task 6 — Verify the live Hostless pilot

Depends on Task 5 and authorized use of a Public credential in the job.
Reuse the fixed 500-symbol manifest and the local session runner.

On December 2, 2026, a Windows `--single-sweep` run used the original
manifest and the Public credential saved in Windows Credential Manager.
At the 2:20 p.m. ET cutoff it returned 499 fresh exact-cutoff bars, one
missing bar, and a passing result in 165.52 seconds. The oldest returned
bar was 196.26 seconds old at completion. This establishes a Windows baseline
for the hosted sweep. The Public credential is configured in the worker's
private settings.

- [x] Implement the fixed-universe loader with offline tests for selection
  order, ticker normalization, duplicates, and altered or missing input.
  Verify that an accepted list reaches the existing runner.
- [x] Follow the [hosted validation runbook](provider-experiments.md#validate-the-hosted-pilot-universe)
  to provision the archived list and verify all 500 symbols without Public calls.
  The December 4, 7, and 8 sessions ran on the provisioned 500-symbol list,
  which the runner checks again before any Public call. No separate
  validation record was kept.
- [ ] Start one `--single-sweep` run during the regular session. Require at
  least 475 fresh bars within five minutes and compare coverage and duration
  with Windows. Verify one sweep ran, pause the worker, and confirm $0 usage.
  Preserve only aggregates for review.
  Not recorded. The December 4, 7, and 8 full sessions replaced this
  rehearsal; keep it open only if a single-sweep comparison is still wanted.
- [ ] Verify a card-free worker can run beyond the
  [30-minute cron limit](https://docs.hostless.cloud/app/cronjobs).
  Run one full regular session from Hostless. Require at least 74 of 77
  scheduled sweeps to pass with no sustained throttling. Investigate undercoverage,
  missed slots, timeouts, and provider failures before enabling recurrence.
  Use hosted logs to confirm the job kept running after the local browser or
  computer disconnected.
  The full-session runs are recorded below. The confirmed computer
  disconnect and continuous process uptime remain pending.
- [x] Record deploy revision, settings, evidence, and any provider
  verification gaps in a focused documentation commit and PR.
  See the [hosted collector evidence](provider-experiments.md#record-hosted-collector-evidence)
  from PRs #59 and #63.

The December 4, 2026 Hostless session passed 74 of 77 sweeps, with two
timeouts, one low-coverage sweep, and no sustained throttling. The original
summary appeared at 3:59:35 p.m. ET. Hostless restarted the worker after it
exited and emitted separate summaries with all slots missed. The worker was
paused after that trial. Final charges for the December 4 trial remain
unverified, and the successful wait-for-pause behavior after that deployment
was never observed.

The [December 7 hosted record](provider-experiments.md#record-hosted-collector-evidence)
documents the owner's acceptance of 73 passing sweeps for that session,
one final summary, a running worker after close, and USD 0.00 spent at the
evening billing check. The offline checker reported incomplete evidence for the
76 sweep records visible in Hostless. At 8 p.m. ET the worker's sampled CPU
usage was zero, and the prior instability alert's last observation preceded
the session's opening record. The 2:25 p.m. ET record, continuous process
uptime, confirmed computer disconnect, and later pause remain pending. The
timeout and coverage causes remain open after the aggregate review.

## Task 7 — Enable recurring collection

Enable the [recurring worker](provider-experiments.md#run-recurring-hostless-collection)
after verifying the hosted full-session shutdown behavior.

- [x] Recheck offline scheduling for normal sessions, holidays, early closes,
  and Eastern daylight saving changes. The fixtures cover skipping closed
  days, skipping late restarts, running sweeps serially, and emitting one
  final summary before waiting for shutdown.
- [ ] Verify that the hosted schedule and retries allow only one active sweep.
- [x] Ship calendar logic and offline tests in
  [PR #50](https://github.com/brobinson5221/stock-vision/pull/50).
- [x] Verify a scheduled cloud run starts before the first slot. The
  December 8 run started automatically on revision `25612c1`. Through the
  11:35 a.m. ET sweep, 23 of 25 slots passed, with one low-coverage sweep and
  one timeout. The morning billing view showed USD 0.00 spent this cycle.
- [x] Record the worker's final report, the owner's acceptance of 73 of 77,
  the post-close running state, and USD 0.00 spent. See the
  [December 8 evidence](provider-experiments.md#record-hosted-collector-evidence).
- [ ] Recover the 12:55 p.m. ET record if available and rerun offline
  reconciliation. Keep the automated 74-of-77 verdict distinct from the
  owner's acceptance. A confirmed computer disconnect remains unverified.

### Task 7a — Validate the S&P 500 manifest

The owner's acceptance of the recurring baseline allows offline manifest
work to start. Verify the target in a separate trial before wiring S&P 500
data into the private screener.

- [x] Cross-check the dated 503-symbol candidate and record its checksum in
  the [manifest runbook](provider-experiments.md#prepare-the-sp-500-trial-manifest).
  Prepare the pinned file offline and reject changed dates, duplicates,
  unsupported ticker formats, and checksum mismatches in fixture checks.
  The collector reviewer also identified malformed equity rows and partial
  output on write failure. Reject those rows and publish only a complete file.
- [x] Add fixed-session `@sp500` support with a separate pinned hosted
  setting and offline validation. Check the 478-of-503 freshness cutoff,
  reject recurring or late full-session use, and verify the existing IJR
  path. See the [trial runbook](provider-experiments.md#run-the-separate-sp-500-trial).
  The collector and market-data reviewers checked the start boundary and
  response validation. Fix the runbook boundary and reject substituted tickers.
- [x] Run a separate hosted trial and record the
  [December 9 aggregates](provider-experiments.md#december-9-2026-sp-500-trial).
  The trial passed 76 of 77 sweeps with no sustained throttling, and
  post-close spending showed USD 0.00. All sweep records reconciled. The
  worker returned to recurring IJR after close.

### Task 7b — Refresh S&P 500 membership before recurring collection

- [x] Add an [offline refresh command](provider-experiments.md#verify-an-sp-500-membership-refresh-offline)
  that validates a dated export, share classes, duplicate tickers, and
  provider coverage before replacing the stored list.
- [x] Preserve the last verified list across refresh failures and restarts.
  Log the source date, count, checksum, and refresh result. Test unchanged
  membership, valid additions and removals, and stale or incomplete input.
- [x] Review the [hosted source and storage prerequisites](intraday-pilot-plan.md#hosted-sp-500-refresh-prerequisites)
  and record the database estimate and upcoming account limits.
- [x] Compare the DataHub list with the pinned trial and check the smallest
  worker disk in the live Hostless form.
- [x] Record the USD 0 per month storage quote and verify a synthetic saved
  list, a rejected replacement, and role isolation.
- [x] Verify that two separate TLS connections using the restricted test
  role return the same checksum locally.
- [x] Verify the [restricted storage probe](provider-experiments.md#december-10-2026-hosted-storage-result)
  returns the saved checksum across isolated Hostless worker restarts.
- [x] Hold announced changes out of the saved list until their effective
  session, flag a stale saved list, and add a record mode for candidate
  snapshots, verified offline in [PR #80](https://github.com/brobinson5221/stock-vision/pull/80).
  Codex reviewed the plan twice before the build.
- [x] Run recurring collection on the dated S&P 500 list: pinned base, announced
  changes in a private setting, and a checksum pin per effective session,
  verified offline in [PR #83](https://github.com/brobinson5221/stock-vision/pull/83).
  This replaces the DataHub and storage rollout for now.
- [x] Switch the hosted worker to `--recurring --stay-alive @sp500` after a
  `--validate-universe` check. On December 10 after the close, worker
  `sv-smoke` moved to revision `1b61133` with the
  `STOCK_VISION_SP500_CHANGES` setting. The startup check passed with 503
  symbols and source date 2026-12-07. Rollback is
  `--recurring --stay-alive @pilot`.
- [x] Confirm the first recurring S&P 500 session on December 11: the opening
  record's `universe_sha256`, the summary verdict, and post-close billing.
  Recorded in the [deployment history](deployment-history.md)
  and the [gap analysis](plans/sweep-gaps/analysis.md): 64 of 66 logged sweeps
  passed, with 11 silent slots and no summary line.
- [x] Confirm the December 21 changes take effect at that session's open:
  the opening record's `universe_sha256` matches the December 21 pin, and
  the December 18 session still uses the December 7 list. Both held; see the
  [deployment history](deployment-history.md).

Deferred by PR #83. The items below belonged to the DataHub and storage
rollout that PR #83 replaced. Reopen them only if the dated private setting
stops being enough.

- [ ] Record the Friday-close and Monday pre-open DataHub candidate snapshots
  for the December 21 changes. Deferred.
- [ ] Verify access to a dated constituent feed and the provider ticker
  reference. Verify usage and credentials for a recurring writer. Deferred.
- [ ] Deferred. Connect the verified inputs to the pre-market runner. Verify refresh and
  restart fallback on Hostless before switching recurring collection.
  Include `refresh_sp500.py` in both collector image targets, define the
  9:30 to 9:35 restart window, accept a freshly checked but unchanged export,
  and make the log checker report exit code 3 membership as degraded.
  Support a ticker that leaves and later rejoins the index before relying on
  long-lived notice history. Reject exchange holidays as `--session`, and
  bind each saved list to the notice history it was verified against so a
  restored older `.changes.json` cannot roll membership back.

The offline command, the hosting and source evidence, and the dated-list
rollout shipped in separate PRs (#70 to #73, #80, and #83). Record the first
S&P 500 session result in a documentation PR.

## Task 8 — Publish validated snapshots privately

Start synthetic verification after Task 7. Publishing S&P 500 snapshots
also depends on Task 7a and a verified $0 storage and app layout. Keep the public
Hostless and Vercel paths on the sample dataset.

- [x] Verify authenticated access and private storage with synthetic data.
  Test that anonymous requests and public deployments cannot retrieve
  private prices. Commit the access boundary and its checks together.
  On December 10 the owner finished steps 1 to 4 of the
  [private storage runbook](provider-experiments.md#publish-sp-500-sweeps-to-private-storage):
  migration, owner user with sign-ups off, writer password, and the synthetic
  access check, which passed; the synthetic rows were removed. The private
  page's sign-in, TOTP, and private-window checks also passed on December 11.
- [ ] Test that a passing sweep publishes atomically and a failed sweep
  preserves the last valid snapshot across process restarts. Verify that
  screener requests make zero provider calls. Commit the storage and source
  changes with their fixture tests.
  PR A adds the owner-only Supabase schema, the `@sp500` publish step, and
  disposable-PostgreSQL tests for validation, idempotent retries, both lock
  orders, pruning, and the anonymous, `aal1`, second-user, and owner reads.
  Hosted setup and the synthetic access check follow the
  [private storage runbook](provider-experiments.md#publish-sp-500-sweeps-to-private-storage).
  PR B adds the [private screener page](provider-experiments.md#deploy-the-private-screener-page):
  password plus TOTP sign-in, owner-only reads with the publishable key, a
  public build with no Supabase code, prior-session labels from the open, and
  the collector's market calendar.
  PR 89 closes most PR A security follow-ups: the writer's connection limit
  and default timeouts, error text without tickers, and the CI PostgreSQL
  image pinned by digest. Apply its migration once on the hosted project,
  outside market hours.
  The private Vercel project is deployed and its sign-in, TOTP, and
  private-window checks passed on December 11 (see the
  [deployment history](deployment-history.md)).
  Done on December 11: the writer hardening migration (PR 89) was applied and
  runbook step 5 is on (see the deployment history). The first
  `@sp500` snapshot was published on December 14 (see the deployment history).
  Names and sectors were loaded the same
  day (runbook step 2). The stale label was checked that evening.
- [x] Record the verified base migration in the hosted migration history and
  preserve both probe entries. See the
  [deployment history](deployment-history.md).
- [x] Use the
  [Supabase CLI](provider-experiments.md#preview-hosted-supabase-migrations)
  against a disposable copy of the hosted history to verify migration selection.
- [x] Record writer hardening (applied in the SQL editor) in the hosted ledger
  with the owner's approval. Done on December 12; see the
  [deployment history](deployment-history.md).
- [ ] Before the next CLI deployment, repeat the preview against hosted
  Supabase. On December 12 CLI queries reached the project through the
  Management API; the direct database connection, which failed on
  December 11, is still unchecked.
- [x] Audit functions that PUBLIC can execute in other schemas (PR A
  follow-up N3). Checked on December 12 with read-only queries: the writer can
  use only the `public` and `private_prices` schemas, `public` holds no
  functions, and in `private_prices` it can run only `publish_snapshot` and
  `record_collector_day`. Supabase's own schemas (`auth`, `storage`,
  `extensions`, `vault`, `realtime`, `graphql`) are closed to it. What remains
  is the built-in `pg_advisory_lock` family in `pg_catalog`: the hosted
  `postgres` login is not a superuser, so it cannot revoke PUBLIC's access.
  The owner accepted that risk on December 12: a leaked writer password could
  hold the publish lock (sweeps still run, publishes fail) and the writer's own
  session can lower its `statement_timeout`. Mitigation: rotate the writer
  password with `scripts/writer_password.py` if it leaks.
  Bump the pinned CI PostgreSQL digest by hand when 17-alpine gets a fix.
- [x] Verify price timestamps, unavailable rows, and stale states in Chromium.
  PR B's Playwright suite checks these against a mocked Supabase project;
  on December 14 timestamps, unavailable rows,
  and a five-stock comparison passed on real data. The stale label was checked
  there that evening by moving only the browser's clock forward.
  Run pytest, frontend lint/build, Chromium, and runtime smoke checks. Compare
  a sample of completed bars with an independent feed and record gaps.

## Task 9 — Benchmark a larger stock universe

Depends on a passing baseline. Use a separate trial so the regular schedule
keeps its verified configuration. Follow the
[604-symbol trial plan](intraday-pilot-plan.md#604-symbol-trial-plan).

- [x] Write the trial plan: the go or no-go check, the runner change, one
  trial day on the existing worker, pass and fail criteria, rollback, and
  USD 0 cost.
- [x] Project the 604-symbol sweep time from the December 11 S&P 500
  `elapsed_seconds` and decide whether a hosted trial day is worth running.
  The projected median of about 326 seconds is over 300, so the hosted trial
  day is skipped. See the
  [step 0 result](intraday-pilot-plan.md#604-symbol-trial-plan).
- [ ] Skipped at a five-minute cadence. A ten-minute cadence fits the
  projection (see the plan's ten-minute option) but is not approved. Add a
  fixed-session `@trial604` selector with a pinned count and checksum,
  refused for recurring runs and publishing, with offline tests.
- [ ] Skipped by the step 0 result unless the owner reopens it: run a cloud
  trial with the 604-symbol list before changing the scheduled universe. Require at least 95% fresh coverage within five minutes and confirm
  $0 usage. Record the maximum observed runtime and failed or missing symbols
  as aggregates.
- [ ] If the larger test passes, make universe size configurable and verify
  the coverage calculation for both sizes. If the deadline fails, evaluate
  a slower cadence or a different data source before changing price semantics.

## Task 10 — First private screens

Owner-approved order (December 11): watchlist first; sector price bands were cut. The draft proposal is
[the private screens proposal](private-screens-proposal.md). Screens that need earlier sweeps
(movers, change since the last close) wait for a read-only view and for real
sessions to confirm the stored data.

- [x] Watchlist screen: add and remove tickers from the table, a toggle between
  all stocks and the watchlist, saved in the browser, with unit and Chromium
  tests. No schema, collector, Hostless, or Vercel change.
- [x] Owner approved the movers and last-close mockups on December 12 (public
  sample build, made-up comparison prices).
- [x] Restyle the screens: the owner chose the trading desk style (PR 144), and the market board redesign (PR 167) followed.
- [ ] Owner-only view of the first and previous sessions' sweeps, then today's
  movers and change since the last close. Built; see Task 11. Pending the hosted
  migration and the owner's check.

## Task 11 — Match the public demo to the private page

The owner asked for the public demo to match the private page, with nothing
sensitive in it. Reading: same screener features, built per site. The public
build now has the watchlist (browser-only, over the fictional sample); the
private build keeps real prices, Supabase, sign-in, and freshness. Plan only, no
schema, collector, Hostless, or Vercel change.

- [x] Shared watchlist (`features/screener/useWatchlist.tsx`) used by both builds;
  public watchlist view loads the sample's pages and browses them locally.
- [x] `check:public-bundle` fails on Supabase, auth, and other private-only text
  in the public build (unit-tested), and private-only CSS moved out of the
  public stylesheet.
- [x] Private movers and change since the last close built on stored sweeps, private-only
  ([plan](plans/private-change-views/plan.md)). Applying the view to hosted Supabase is pending.

## PR checkpoints

Branch each PR from freshly fetched `origin/main`. The recurring evidence,
the S&P 500 manifest and trial, the dated-list rollout, and the private
storage and page PRs (#84, #88, #89) have shipped. Next come documentation PRs
for the December 11 session and each hosted Task 8 step, then the Task 9
`@trial604` code PR if step 0 says the trial is worth running. Use `pr` for each body and `create-pr` for submission and CI
verification. Leave squash merging to the user.
