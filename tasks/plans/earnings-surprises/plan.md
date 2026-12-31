# Past earnings surprises (idea 73)

Approved by the owner on 2026-12-24 with the [idea list](../ideas/plan.md),
without a separate look approval. Cost: $0.

## Source (checked 2026-12-28)

Finnhub free plan, `GET /stock/earnings`, with the key already used for
[fundamentals](../fundamentals/plan.md).

- The [endpoint's page](https://finnhub.io/docs/api/company-earnings) says the
  free tier returns the last 4 quarters.
- [Terms](https://finnhub.io/terms-of-service): personal, non-professional use;
  no sharing; delete the data when the account ends. So it shows only on the
  signed-in private page.

## Behaviour

- Stock page: an "Earnings against expectations" section. One sentence says
  whether the company usually beats or misses, then up to four quarters with the
  expected and actual profit per share and Beat, Met or Missed.
- Both figures are compared as shown, rounded to the cent. "Usually" needs at
  least three quarters on the same side; otherwise the record is mixed, and with
  under three quarters no verdict is given.

## Steps

1. Migration `20261228080000_private_surprises.sql`, the same shape as filings:
   one row per ticker with up to four quarters, owner-only view
   `private_surprises`, and `publish_surprises(jsonb)` for the writer. Errors
   never name a ticker.
2. `scripts/publish_surprises.py`: one request per ticker.
3. The collector runs it after each close, after the filings, only while
   `STOCK_VISION_SURPRISES=on`. Each weekday it asks for a different fifth of
   the list (about 101 stocks, about two minutes), so every stock is refreshed
   weekly. A run by hand asks for all of them (about ten minutes).
4. Stock page section, replay rows, docs.

## Edge cases

- Switch unset: no request and no log line.
- Under 90% of the asked tickers answered, or under half with any quarter:
  publish nothing. 401 or 403 stops at once. 429 waits once.
- A ticker not asked, or that did not answer, keeps its row and date; a ticker
  that left the snapshot is dropped.
- A quarter with a missing or non-finite figure or no date is skipped.
- Holidays skip that weekday's fifth for a week, so the page warns only after 15
  days.
- Not loaded yet, no quarters, unreadable view and old data each say so.

## Acceptance

- [x] SQL test: the writer publishes and cannot read; only the owner reads; bad
  payloads are refused without a ticker in the error.
- [x] Script tests with a fake Finnhub: mapping, newest four, the weekday fifth,
  thresholds, 429, 403, no secret or ticker in output.
- [x] Page tests: verdicts, empty, not loaded, unreadable, old.
- [x] Ruff, ty, pytest and frontend checks pass.
- [x] Owner: apply the migration and set `STOCK_VISION_SURPRISES` to `on`.

## Review

Codex was out of usage on 2026-12-28, so the plan and code each got one
self-review.

Checked with the owner's key on 2026-12-28: the endpoint answers with four
quarters on the free plan, for `BRK.B` as written. Not proven: a full run of
all tickers, and the time the worker takes.
