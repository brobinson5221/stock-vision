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

## Keep plans and checklists current

- [ ] Run the weekly staleness audit (Mondays, 8:35 AM ET); first run Monday
  2026-12-14. It opens a docs-only PR only when something is stale.

## Task: Approved improvements

Approved by the owner on December 13; the order, cost notes, and decisions are
in the [improvements plan](plans/improvements/plan.md). Each line is its own
task and PR: claim it first, and get the owner's approval of a screen's look
before building its UI. Denied: 3, 4, 38, 40.

### Reliability and trust

- [x] 41 ntfy.sh push notifications (long random private topic).
- [ ] 42 UptimeRobot checks for the Vercel pages (optional).

### Calm or jumpy, added December 24

- [x] Calm or jumpy list.

### Screens that need no real data

- [x] 17 Watchlist notes.

### Screens and signals that need the first real snapshot

The first real snapshot arrived on December 14. Wait for the owner-only view (Task 10 follow-up).

- [x] Market pulse line, added December 24.
- [x] 7 Sparkline per row from stored sweeps.
- [x] 11 Since-last-visit movers.
- [x] 12 Unusual-move flag.
- [x] 13 Gap-up and gap-down list.
- [x] 14 Relative strength versus the S&P 500 and the sector.
- [x] 15 New high and new low list.
- [x] 16 Volume proxy. Public's bars include volume; the page shows the session's total.
  The live steps are in the [volume runbook](provider-experiments.md#add-the-volume-column).
- [x] 43 Starter screens; [plan](plans/starter-screens/plan.md).
- [x] 44 Sector page: one sector's stocks ranked by their move.

### Daily rhythm

- [x] 25 Morning briefing email, sent from the collector worker through Resend.
- [x] 26 Close diary, template-based, stored privately (no paid AI model).
- [x] 28 Weekend recap, template-based (no paid AI model).
- [x] 27 Price alerts through ntfy.sh. Needs the watchlist on the server; relax
  the browser-only rule in `AGENTS.md` only in this PR, with the owner's
  sign-off on it.

### Bigger swings

- [x] 37 Keep longer history: 90 days, about 55 MB of the 500 MB free limit
  (measured December 24). Live after the
  [migration](provider-experiments.md#keep-90-days-of-history).
- [x] 36 Backtest a screen against stored history ([plan](plans/backtest/plan.md)).
- [x] 36 live step: the owner applied `20261224220000_private_daily_closes.sql`.
- [x] 39 Second price source cross-check on about 20 tickers per sweep
  ([runbook](provider-experiments.md#cross-check-prices-against-alpaca); off until the
  owner adds the keys).

### Added on December 24

- [x] Earnings dates this week ([plan](plans/earnings-dates/plan.md)).

### Added December 24

- [x] 43 Streaks: stocks up or down several sessions in a row. [Plan](plans/streaks/plan.md).

- [x] 44 Five-day movers ([plan](plans/week-movers/plan.md)).

### Own score, added December 24

- [x] Own score ranking: the "My score" view
  ([plan](plans/own-score/plan.md)).

### 20-day average, added December 24

- [x] 44 Stocks crossing above or below their 20-day average ([plan](plans/average-crosses/plan.md)).
  Lists nothing until 20 sessions are stored.

## Ideas for later

Approved on December 24, to build when the owner has time; the boxes are in the
[ideas plan](plans/ideas/plan.md).

## Task: PR 151 review follow-ups

[Plan](plans/review-fixes/plan.md).

- [ ] Two tabs saving group names at the same instant can lose one: `useStored`
  reads then writes without a cross-tab lock. Left on December 21: one person
  cannot type in two tabs at once.

## Failure-driven work during every task

- [ ] For observed failures, retain the logs and reproduce the cause.
- [ ] Add a focused regression test; extend CI only when coverage is missing.
- [ ] Demonstrate the check fails before the fix and passes after it.
- [ ] Record unavailable checks honestly; infrastructure outages are not code passes.

## Task: PR 200 review follow-ups

- [x] If an automatic reload removes the focused sector block, move focus to another block or to
  the Filters button.

## Task: Stock page

[Plan](plans/improvements/plan.md#added-on-december-24).

- [x] A stock's symbol opens its price lines and key numbers, with a browser test.
- [ ] Owner: approve the look from the PR screenshots.

## Task: Two-row menu and tighter page

[Plan](plans/two-row-menu/plan.md).

- [x] Sections menu, one-line header with "Details", compact tiles, with browser tests.
- [x] Refresh the saved pictures from the CI run.
- [ ] Owner: approve the look from the PR screenshots.

## Task: News headlines

[Plan](plans/news-headlines/plan.md).

- [x] Fetch, storage and the list on the stock page, with tests.
- [ ] Owner: approve the look from the PR screenshots.
- [ ] Owner: apply the migration and set `STOCK_VISION_NEWS` to `on`.

## Task: PR 263 review follow-ups

- [ ] A retried `mark_filter_alerts` or `mark_price_alerts` (the reply was lost after
  the commit) counts the same delivery twice against the daily limit.
- [ ] A failed reload of the daily closes keeps the older prices without saying so.
- [ ] Two tabs editing one switched-on filter: a delayed older write can replace the
  newer criteria.
- [ ] "My page" blocks wait for the matching price history, so after a rejected history
  read they show the previous sweep's prices until the next publish.
- [ ] Reload does not retry a failed alert history or daily closes read when the
  snapshot is unchanged.
- [ ] A browser that can read but not write local storage can switch a filter alert on
  and then not recognize it as its own.
- [ ] "Sector strip" picked without "Stock blocks" offers a sector filter that changes nothing.
