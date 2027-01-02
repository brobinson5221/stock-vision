# Insider buying and selling (idea 71)

Approved by the owner on 2026-12-24 with the [idea list](../ideas/plan.md). The
owner waived separate look approval for this group. Cost: $0.

## Source (checked 2026-12-28)

Finnhub free plan, `GET /stock/insider-transactions`, with the key already used
for [fundamentals](../fundamentals/plan.md). The project's key answered it on
2026-12-28, and the [terms](https://finnhub.io/terms-of-service) are the same
personal use as [SEC filings](../sec-filings/plan.md), so trades show only on the
signed-in private page. Nothing asks the SEC for anything automatically.

Seen on 2026-12-28:

- One row is one line of a Form 4: name, shares changed, shares held after,
  price, transaction code and the filing's accession number as `id`.
- Codes include awards, option exercises, tax withholding and gifts. Only `P`
  (open-market or private purchase) and `S` (sale) are a choice to buy or sell.
- There is no role, no planned-sale (10b5-1) flag and no company-wide total.
- One filing can hold identical lines that are both real: one checked by hand had
  two family companies selling equal shares. So identical lines in one filing
  are kept, and the same line repeated by a later filing (an amendment) is not
  counted again.
- A year of a very active stock was about 700 rows, with no cut-off seen.

## Behaviour

- Stock page: "Insider buying and selling", under SEC filings. A total of buys
  and sales over the last 180 days, then the five newest: person, bought or sold,
  shares, average price, value, trade date and report date. One person's lines
  for one day and direction are one entry.
- It says who counts as an insider (officers, directors, owners of more than
  10%), that the role and any advance sale plan are not listed, and what is left
  out. It always links to the company's Form 4 list on sec.gov.

## Steps

1. Migration `20261228110000_private_insiders.sql`, the same shape as filings:
   one row per ticker with up to five entries and the totals, an owner-only view
   `private_insiders`, and `publish_insiders(jsonb)` for the writer.
2. `scripts/publish_insiders.py`: one request per ticker. The collector asks about a fifth of the list each
   weekday, so a stock's trades can be a week old; a run by hand asks about all of them.
3. The collector runs it after the filings fetch, only while
   `STOCK_VISION_INSIDERS=on`. About two minutes for a fifth; ten live tickers took 13 seconds on 2026-12-28.
4. `insiders.ts` (reading), `StockInsiders.tsx`, replay rows, docs.

## Edge cases

- Switch unset: no request and no log line.
- Under 90% of tickers answered, or under half with any row of any code: publish
  nothing and keep what is stored. 401 or 403 stops at once. 429 waits once.
- A ticker with rows but no buys or sales is stored with none.
- Left out: derivative rows, other codes, a zero or missing price (not a market
  trade), a change whose sign contradicts its code, a trade dated in the future or
  over 180 days ago, and a row with no name or no valid dates.
- A ticker that did not answer keeps its row and date; one that left the
  snapshot is dropped. No ticker or name appears in logs or database errors.
- No trades, not loaded yet, view unreadable, and older than fifteen days each say
  so.
- Known limit: an amendment that changes a price or share count shows beside the
  line it replaces, because Finnhub does not say which filing amends which.
  Several related holders each reporting one shared trade would each count.

## Acceptance

- [x] SQL test: the writer publishes and cannot read; only the owner reads; bad
  payloads are refused without a ticker or name in the error.
- [x] Script tests with a fake Finnhub.
- [x] Page tests: totals, entries, empty, not loaded, unreadable, old, bad rows,
  narrow screen, accessibility.
- [x] Ruff, ty, zizmor, pytest, pre-commit and frontend checks pass.
- [x] Owner: approve the migration (applied December 30, [history](../../deployment-history.md)).
- [x] Owner: set `STOCK_VISION_INSIDERS` to `on` (December 30, [history](../../deployment-history.md)).

## Review

Codex was out of usage on 2026-12-28, so the plan and code got one self-review.
It found one fault, a tiny price that would round to zero and have the database
refuse the whole payload; it is fixed and tested. The saved stock page
screenshots need refreshing from the CI run, because the page has a new section.
