# News headlines on the stock page

Approved by the owner on 2026-12-24. Cost: $0.

## Source (checked 2026-12-24)

Finnhub free plan, `GET /company-news`, with the key already used for
[fundamentals](../fundamentals/plan.md).

- [Pricing](https://finnhub.io/pricing): the free plan includes company news,
  "1 year and real-time updates", 60 calls a minute.
- [Terms](https://finnhub.io/terms-of-service): personal, non-professional use;
  no sharing of the data or results derived from it; delete it when the account
  ends. So headlines show only on the signed-in private page.

## Steps

1. Migration `20261224235000_private_news.sql`: one row per ticker with up to
   five headlines, an owner-only view `private_news`, and `publish_news(jsonb)`
   for the writer. Errors never name a ticker.
2. `scripts/publish_news.py`: one request per snapshot ticker for the last seven
   days, storing headline, source, link and time only.
3. The collector runs it after each close, after the fundamentals fetch, only
   while `STOCK_VISION_NEWS=on`, so it cannot touch a price sweep.
4. Stock page: a "News" list that reads only the opened ticker's row.

## Edge cases

- Switch unset: no request and no log line.
- Under 90% of tickers answered, or under half with any headline: publish
  nothing and keep the stored headlines. 401 or 403 stops at once.
- A ticker that did not answer keeps its stories and fetch date; a ticker that
  left the snapshot is dropped.
- A link that is not `https` is skipped by the fetch, the database and the page.
- No stories, not loaded yet, unreadable, and older than four days each say so.

## Acceptance

- [x] Code, tests and a self-review (Codex is out of usage until 2026-12-27).
- [ ] The owner approves the look from made-up screenshots in the PR.
- [ ] Migration applied and the switch set, by the owner.
