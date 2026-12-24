# Stock Vision task checklist

Only open work is listed here. Finished tasks were removed; Git history has them.

## Subagent rollout checkpoints

The [intraday pilot checklist](intraday-pilot-todo.md) owns the remaining
collector and private S&P 500 screener milestones. Review-role trials below
run when matching work comes up.

The owner accepted the December 8 recurring result of 73 of 77. The
[provider runbook](provider-experiments.md#record-hosted-collector-evidence)
records the separate automated verdict and the missing log entry.

- [ ] Complete the hosted collector checks in Task 6. Verify the final
  summary and threshold, the worker waiting without a restart, and the
  post-run cost. Record the available disconnect evidence and any gaps.
- [ ] Record which of the five new roles adds verified findings or reduces
  duplicate work when it reviews a matching real change.
  First data point, PR #84: the data engineering reviewer found the same
  ownership blocker as the collector reviewer, so it added no unique finding
  there. The market data, accessibility, architecture, and documentation roles
  have not yet reviewed a matching real change.
- [ ] When a collector failure exposes a coverage gap, add a synthetic
  regression fixture and exercise it in existing offline CI with the fix.

## Remove the public demo

[Plan](plans/remove-demo/plan.md)

- [x] PR 1: screen tests also run against the private page.
- [x] Owner: disconnected Git on the public Vercel project and turned off
  automatic deploys on the Render service and the paused Hostless web app
  (done 2026-12-24).
- [x] PR 2: delete the demo.
- [ ] PR 3: delete `refresh_sp500.py`.

## Keep plans and checklists current

- [ ] Run the weekly staleness audit (Mondays, 8:35 AM ET); first run Monday
  2026-12-14. It opens a docs-only PR only when something is stale.

## Task: Approved improvements

Approved by the owner on December 13; the order, cost notes, and decisions are
in the [improvements plan](plans/improvements/plan.md). Each line is its own
task and PR: claim it first, and get the owner's approval of a screen's look
before building its UI. Parked: 3, 4, 38. Denied: 40.

### Reliability and trust

- [ ] 41 ntfy.sh push notifications (long random private topic).
- [ ] 42 UptimeRobot checks for the Vercel pages (optional).

### Screens that need no real data

- [ ] 17 Watchlist notes.

### Screens and signals that need the first real snapshot

The first real snapshot arrived on December 14. Wait for the owner-only view (Task 10 follow-up).

- [x] 5 Sector heat strip.
- [ ] 7 Sparkline per row from stored sweeps.
- [ ] 11 Since-last-visit movers.
- [ ] 12 Unusual-move flag.
- [x] 13 Gap-up and gap-down list.
- [ ] 14 Relative strength versus the S&P 500 and the sector.
- [ ] 15 New high and new low list.
- [ ] 16 Volume proxy. First check whether Public's bars include volume.

### Daily rhythm

- [ ] 25 Morning briefing email, sent from the collector worker through Resend.
- [ ] 26 Close diary, template-based, stored privately (no paid AI model).
- [ ] 28 Weekend recap, template-based (no paid AI model).
- [ ] 27 Price alerts through ntfy.sh. Needs the watchlist on the server; relax
  the browser-only rule in `AGENTS.md` only in this PR, with the owner's
  sign-off on it.

### Bigger swings

- [ ] 37 Keep longer history. Check the stored size first; 30 days is about
  140 MB of the 500 MB free limit.
- [ ] 36 Backtest a screen against stored history (after 37).
- [ ] 39 Second price source cross-check on about 20 tickers per sweep.

## Task: PR 151 review follow-ups

Claimed-by: Claude, `claude/fix/review-follow-ups`; [plan](plans/review-fixes/plan.md).

- [ ] Two tabs saving group names at the same instant can lose one: `useStored`
  reads then writes without a cross-tab lock. Left on December 21: one person
  cannot type in two tabs at once.

## Failure-driven work during every task

- [ ] For observed failures, retain the logs and reproduce the cause.
- [ ] Add a focused regression test; extend CI only when coverage is missing.
- [ ] Demonstrate the check fails before the fix and passes after it.
- [ ] Record unavailable checks honestly; infrastructure outages are not code passes.

## Task: Price class-share tickers

Claimed-by: Claude, `claude/fix/class-share-prices`; [plan](plans/class-share-prices/plan.md).

- [x] Owner: redeploy the collector outside market hours.
- [x] A full session stores their closes and reports `never_priced: 0`.

## Task: PR 200 review follow-ups

- [ ] If an automatic reload removes the focused sector block, move focus to another block or to
  the Filters button.

## Task: Stock page

Claimed-by: Claude, `claude/feat/stock-page`; [plan](plans/improvements/plan.md#added-on-december-24).

- [x] A stock's symbol opens its price lines and key numbers, with a browser test.
- [ ] Owner: approve the look from the PR screenshots.

## Task: News headlines

Claimed-by: Claude, `claude/feat/stock-news`; [plan](plans/news-headlines/plan.md).

- [x] Fetch, storage and the list on the stock page, with tests.
- [ ] Owner: approve the look from the PR screenshots.
- [ ] Owner: apply the migration and set `STOCK_VISION_NEWS` to `on`.
