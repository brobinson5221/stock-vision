# Earnings dates

Approved by the owner on 2026-12-24: show which stocks report this week. Cost: $0.

## Source (checked 2026-12-24)

Finnhub free plan, `GET /calendar/earnings`, with the key already used for
[fundamentals](../fundamentals/plan.md).

- [Pricing](https://finnhub.io/pricing): the free plan includes the US earnings
  calendar, "1 month and real-time updates", 60 calls a minute.
- [Terms](https://finnhub.io/terms-of-service): personal, non-professional use;
  no sharing of the data or results derived from it; delete it when the account ends.
- The [API schema](https://finnhub.io/static/swagger.json) has no confirmed or
  estimated flag, so every date is shown as an estimate.

## Steps

1. Migration `20261224223000_private_earnings.sql`: a one-row table with the
   fetched window and its rows, an owner-only view `private_earnings`, and
   `publish_earnings(jsonb)` for the writer. Errors never name a ticker.
2. `scripts/publish_earnings.py`: one request per day for this week and next
   (14 calls, so a busy week is never cut off), keeping snapshot tickers only.
3. The collector runs it once after each close, only when
   `STOCK_VISION_EARNINGS=on`, after the fundamentals fetch.
4. Private page: an "Earnings" view listing this week's reports (next week's on
   a weekend), with each date marked as an estimate.

## Edge cases

- Switch unset: no request and no log line.
- Any day fails, or a reply has the wrong shape: publish nothing and keep the
  stored week. 401 or 403 stops at once; 429 waits 60 seconds and retries once.
- An empty week is a real answer and is stored.
- A stored window that misses the shown week says so instead of "no reports".
- A fetch older than four days shows a warning.
- View missing: the Earnings view says it is unavailable; prices still show.

## Acceptance

- [ ] Code, tests and a self-review (Codex is out of usage until 2026-12-27).
- [ ] The owner approves the look from made-up screenshots in the PR.
- [ ] Migration applied and the switch set, by the owner.
