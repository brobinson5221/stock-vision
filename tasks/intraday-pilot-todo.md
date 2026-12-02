# xang1234 refresh and intraday checklist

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

## Task 4 — Verify Public through a live trading session

- [x] Compare the pre-SDK live probe against the 500-stock target. Public
  returned 499 exact-minute bars in 137.56 seconds with zero HTTP 429 responses.
- [x] Verify the SDK collector can authenticate without prompting and retrieve
  completed bars using the saved Windows credential. AAPL and MSFT both passed.
- [x] Run the SDK collector on the same 500 symbols. Report exact-cutoff
  coverage, freshness at completion, elapsed time, and provider failures.
- [x] Add the local session runner with an offline check for cadence, overlap,
  failed sweeps, and report totals. Commit the runner and its checks together.
- [ ] Run one regular session at five-minute intervals. Compare the aggregate
  results against the [pilot thresholds](intraday-pilot-plan.md#trial-and-success-criteria).
  Commit the aggregate evidence and reproduction instructions separately.

Depends on Task 3 and the merged SDK collector. Keep live calls out of CI.
Record independent price accuracy as unverified until there is a comparison feed.

On December 1, 2026, the SDK sweep had 499 exact-cutoff and 499 fresh bars out
of 500 at the 1:32 p.m. ET cutoff. It took 163.88 seconds and completed without
a reported provider error. The prior probe selected the first 500 distinct
eligible U.S. equity tickers in the November 27 IJR holdings file. The original
manifest SHA-256 was
`fffd1cd0e36ad642ee575788933490ab98b015fe960d4578c67390e9a5cb47f4`.

## Task 5 — Show verified snapshots in the private screener

- [ ] After Task 4 passes and its PR merges, branch from refreshed
  `origin/main`. Commit the snapshot source and API contract with fixture tests
  for missing rows, retained snapshots, and zero upstream calls on reads.
- [ ] Commit the UI source, timestamp, and stale-state display with its browser
  checks. Run pytest, frontend lint/build, Chromium, and runtime smoke checks.
- [ ] Keep the public demo on sample data and verify that live snapshots are
  served only through the private setup.

## PR checkpoints

- [ ] Publish the revised plan and per-commit documentation rule as one docs PR.
- [ ] Publish Task 4 after the plan PR merges. Publish Task 5 after Task 4
  passes and merges.
- [ ] Use `pr` for each PR body and `create-pr` to open the PR and verify its
  latest checks. Leave squash merge to the user.
