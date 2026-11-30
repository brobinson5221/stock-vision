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
- [x] Confirm the fixtures run in existing CI. The user confirmed Yahoo access
  for the private pilot. Live coverage and delay are tracked in Task 4.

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

## Task 4 — Probe and measure the live session

- [ ] Confirm one-minute bar coverage and arrival delay on the 15-symbol sample
  using authorized yfinance access. Record upstream request counts where
  observable. Record independent price accuracy as unverified for this phase.
- [ ] Run the 500-stock trial if the probe passes. Report freshness, coverage,
  refresh duration, request volume, and missing-symbol causes.
- [ ] Commit reproducible commands and findings without credentials or payloads.

Depends on Task 3 and provider access. Scope is pilot notes and results.
No time-based CI gate.

## PR checkpoint

- [ ] After the plan merges, branch from refreshed origin/main.
- [ ] Run the full pytest and Chromium suites, benchmark smoke, and Docker smoke.
- [ ] Use pr to write the description and create-pr to open one implementation
  PR and verify its latest CI. Leave squash merge to the user.
