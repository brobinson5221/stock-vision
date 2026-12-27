# SEC filings on the stock page (idea 66)

Approved by the owner on 2026-12-24 with the [idea list](../ideas/plan.md), and
on 2026-12-27 without a separate look approval. Cost: $0.

## Source (checked 2026-12-27)

Finnhub free plan, `GET /stock/filings`, with the key already used for
[fundamentals](../fundamentals/plan.md). Each row links to the filing on
sec.gov.

- [Pricing](https://finnhub.io/pricing) lists SEC filings on the free plan, and
  the project's key returned filings on 2026-12-27.
- [Terms](https://finnhub.io/terms-of-service): personal, non-professional use;
  no sharing of the data; delete it when the account ends. So filings show only
  on the signed-in private page.
- The SEC itself: EDGAR is free and public
  ([privacy page](https://www.sec.gov/privacy): may be copied without
  permission), but automated clients must
  [declare a contact address](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data)
  in the User-Agent. This feature makes **no automated request to the SEC**, so
  no name or email is needed. The page only links there, and the owner's browser
  opens the link.

Seen on 2026-12-27: an answer holds at most 500 filings, and a large bank's is
almost all prospectuses; share classes are asked as `BRK-B`, not `BRK.B`; a few
tickers (GOOG) return nothing.

## Behaviour

- Stock page: a "SEC filings" section with up to five of the company's newest
  10-K, 10-Q and 8-K filings (and their `/A` amendments): form, what it is, date
  filed, link. It always links to the company's full EDGAR list.
- Insider forms and prospectuses are left out.

## Steps

1. Migration `20261227223000_private_filings.sql`, the same shape as news: one
   row per ticker with up to five filings, an owner-only view `private_filings`,
   and `publish_filings(jsonb)` for the writer. Links must start with
   `https://www.sec.gov/`. Errors never name a ticker.
2. `scripts/publish_filings.py`: one request per snapshot ticker for the last
   400 days. A full answer (500 rows) with a missing kind is followed by one
   request per form (10-K, 10-Q, 8-K).
3. The collector runs it after each close, after the other fetches, only while
   `STOCK_VISION_FILINGS=on`, so it cannot touch a price sweep. It is off until
   the owner sets it; about ten minutes of one request a second.
4. Stock page section `StockFilings.tsx`, replay rows, docs.

## Edge cases

- Switch unset: no request and no log line.
- Under 90% of tickers answered, or under half with any filing: publish nothing
  and keep the stored filings. 401 or 403 stops at once. 429 waits once.
- A ticker that did not answer keeps its filings and fetch date; a ticker that
  left the snapshot is dropped. A failed follow-up request counts as no answer.
- A row with another form, no date or a link outside `https://www.sec.gov/` is
  skipped by the fetch, the database and the page.
- No filings, not loaded yet, view unreadable, and older than four days each say
  so; the EDGAR link stays in every state.

## Acceptance

- [x] SQL test: the writer publishes and cannot read; only the owner reads; bad
  payloads are refused without a ticker in the error.
- [x] Script tests with a fake Finnhub: form filter, newest five, the follow-up
  request, thresholds, 429, 403, no secret or ticker in output.
- [x] Page tests: list, links, empty, not loaded, unreadable, old, unsafe link.
- [x] Ruff, ty, pytest and frontend checks pass.
- [ ] Owner: apply the migration and set `STOCK_VISION_FILINGS` to `on`.

## Review

Codex was out of usage on 2026-12-27, so the plan and code each got one
self-review.
