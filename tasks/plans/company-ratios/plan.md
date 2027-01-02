# Value, quality, dividend, trend and report card (ideas 98–102)

The owner said yes on 2027-01-02. Cost: $0. No new request: the collector already
fetches `/stock/metric?metric=all` once a day for each stock.

## What the free data supplies (checked against live replies, 2027-01-02)

| Idea | Figure | Finnhub field |
| --- | --- | --- |
| 98 | `price_to_sales` | `metric.psTTM` |
| 98 | `price_to_book` | `metric.pbQuarterly` |
| 99 | `return_on_equity` (percent) | `metric.roeTTM` |
| 99 | `quick_ratio` | `metric.quickRatioQuarterly` (none for banks) |
| 100 | `payout_ratio` (percent) | `metric.payoutRatioTTM` |
| 100 | `dividend_growth` (percent a year, 5 years) | `metric.dividendGrowthRate5Y` |
| 101 | `yearly`: up to five fiscal years | `series.annual.salesPerShare`, `series.annual.eps` (none for banks) |
| 102 | ranks in the sector | figures already loaded; no storage |

## Gates (a figure that would mislead is stored empty)

1. Finnhub stops its quarterly book value at the last quarter a company had
   positive equity (seen: one last updated in 2016). When the newest
   `series.quarterly.bookValue` period is more than 400 days old, store no
   `price_to_book`, `return_on_equity` or `debt_to_equity`. This also fixes
   stale debt to equity from idea 63. No quarterly series: nothing to judge by,
   keep the figures.
2. `price_to_sales` and `price_to_book` must be above zero; `quick_ratio` zero or more.
3. `payout_ratio` is stored only when zero or more, the company pays a dividend
   (yield above zero) and did not lose money (`epsTTM` above zero).
   `dividend_growth` only when it pays a dividend.
4. `yearly` is `[[fiscal year end, sales per share, profit per share], …]`, oldest
   first, at most five, only years ending in the last 6.5 years, either value
   possibly null; non-finite values are null. Fewer than two years: null.

## Steps

1. Migration `20261229120000_private_company_ratios.sql`: six columns, view
   `private_fundamentals` gains them at the end, publish function takes 7, 10 or
   16 fields.
2. Migration `20261229130000_private_yearly_figures.sql`: column `yearly jsonb`,
   owner-only view `private_yearly_figures (symbol, yearly, fetched_at)`, publish
   function takes 7, 10, 16 or 17 fields. Validates shape: array of at most 5
   `[YYYY-MM-DD, number|null, number|null]`, dates ascending.
3. Collector: `to_row` adds the fields and gates. `run` retries with the old ten
   fields when the database rejects the full rows, so a collector deployed before
   the migrations keeps the daily numbers loading. It logs one line when it does.
4. Page: six numeric columns (sort, CSV, column order, sticky layouts), missing
   values say "Unavailable". Range filtering on them is idea 88's, not built here.
5. Stock page: the six figures; two small bar charts (sales and profit per share,
   read from `private_yearly_figures` for the opened stock only, hidden words
   when the view is missing); a report card ranking the stock in its sector on
   P/E (lowest first, positive only), sales growth, profit margin and debt to
   equity (lowest first), with at least three stocks to compare, stating places
   and never advice.
6. Browser figure cache version goes to 4.

Commit after steps 1–3 (database and collector), after step 4, after step 5.
One draft PR.

## Safe order

Any order. Migrations first is preferred: the old collector keeps sending ten
fields, which the new function takes. New collector first: it falls back to ten
fields. New page first: `select("*")` yields no new fields, so they show
"Unavailable"; the charts say they are unavailable. Rolling the collector back
empties the new figures at the next load and changes nothing else.

## Collector cost

No new requests or run time. Per stock about 300 more bytes sent and stored
(about 150 KB more for 503 stocks, about 550 bytes a row in all, replaced daily). The reply is already
parsed in full.

## Acceptance

- [ ] Python, SQL (Docker), Node and browser tests cover each gate, the
  fallback, old and new payload shapes, missing views and damaged rows.
- [ ] Codex or Claude review with no open blocker.
- [ ] Owner: apply the two migrations, merge, redeploy the collector.
- [ ] The first load after a close shows the figures on the private page.
