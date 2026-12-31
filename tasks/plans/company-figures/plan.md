# Sales growth, profit margin and debt (idea 63)

The owner said yes on 2026-12-28. Cost: $0.

## Decisions

- Source: the Finnhub call that already loads P/E
  (`/stock/metric?metric=all`), under the free plan's personal-use terms noted in
  the [fundamentals plan](../fundamentals/plan.md). No new request, so the run
  after the close takes no longer.
- Fields: `revenueGrowthTTMYoy` (percent), `netProfitMarginTTM` (percent) and
  `totalDebt/totalEquityQuarterly` (a multiple). Checked against live replies on
  2026-12-28 for three companies, one of them a bank.
- A debt to equity below zero means the company owes more than it owns. It is
  stored empty, so it cannot sort as the least indebted.
- Columns that sort and export, and three lines on the stock page. No range
  filters.
- The publish function takes the old seven fields too, so a collector that has
  not redeployed keeps working.

## Acceptance

- [x] Script, SQL, page and browser tests pass.
- [x] Figures saved in the browser before the new columns are downloaded again.
- [x] Reviewed by Claude once; Codex was out of usage.
- [x] Apply `20261228050000_private_company_figures.sql` (2026-12-29, with the owner's approval).
- [ ] Owner: merge.
- [ ] The first run after a close shows the figures on the private page.
