# Analyst ratings (idea 72)

The stock page shows how many analysts say buy, hold or sell, and how that has
changed over the last four months. Ben approved the idea on 2026-12-24. Cost: $0.

## Source, checked 2026-12-28

Finnhub free plan, `GET /stock/recommendation`: its API description marks no
premium requirement, and a live call with the saved free key answered with four
months. The [terms](https://finnhub.io/terms-of-service) are those already
approved for P/E: personal use only, no redistribution, delete the data if the
account ends. Price targets and upgrade lists are paid and left out.

## Design

- Migration `20261228090000_private_analyst_ratings.sql`: one row per symbol
  with up to four months, an owner-only view, a writer-only publish function,
  and `stale_analyst_symbols(n)`.
- `scripts/publish_analyst_ratings.py`: after each close the collector asks about
  the 100 longest-unfetched stocks (about two minutes of calls, one a second), so
  every stock is refreshed about weekly. Finnhub adds a month monthly. Off until
  `STOCK_VISION_ANALYSTS` is `on`. A run by hand asks about every stock (about
  nine minutes).
- `AnalystRatings.tsx` on the stock page. Buy includes strong buy, and sell
  includes strong sell. The change compares the share saying buy, five points or
  more, because the number of analysts changes too.

## Edge cases

- No coverage: the visit is recorded and the page says none are listed. An empty
  answer never erases stored months.
- A symbol Finnhub did not answer keeps its row and stays first in line.
- Fewer than half of the asked stocks rated: publish nothing and try again.
- A month with a missing, negative or non-whole count is dropped.
- Counts not checked for 21 days, or a newest month over 75 days old: the page
  says they are old.
- View missing: only this section says it is unavailable.

## Acceptance

- [x] Script, collector, SQL and page tests with made-up data.
- [ ] Owner: apply the migration, turn it on, see it on a stock page.

## Review

2026-12-28: Codex was out of usage, so Claude reviewed the plan and code itself,
one round. Added a test that runs the job against the real database functions;
no blockers left.
