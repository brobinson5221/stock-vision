# Stock split warnings (idea 70)

A 4-for-1 split cuts the share price to a quarter overnight, which the page
would otherwise show as a huge drop.

## Source, checked December 27, 2026

- **Alpaca** `GET data.alpaca.markets/v1/corporate-actions`
  ([reference](https://docs.alpaca.markets/us/reference/corporateactions-1)):
  forward and reverse splits with their ex-date. It takes the keys the price
  check already uses. The
  [Basic plan](https://docs.alpaca.markets/us/docs/about-market-data-api) is
  free, 200 calls a minute. Neither page says the endpoint is left out of it;
  neither says it is included, so the first live run confirms it.
- **Terms**: the
  [market data agreement](https://files.alpaca.markets/disclosures/library/Alpaca+-+Market+Data+-+Master+Services+Agreement.pdf)
  (dated October 19, 2026), section 6(b), allows an individual personal,
  non-commercial use and forbids redistribution. The list is stored owner-only,
  shown only on the private page, and names Alpaca. Section 20(d) requires
  deleting it if the account is closed.
- Alpaca does not promise when a split appears in its data.
- **Finnhub**'s split page could not be read, so it was not used.

## What it does

- After each close the collector stores the last 90 days' and next 14 days'
  splits of the snapshot's stocks.
- The private page names them above every view and under the symbol in the table.
- The weekend and monthly recap emails restate the older price across a split.

## Not covered

- Other day-to-day and multi-day changes on the page are warned about, not
  restated.
- A price alert set before a split can fire on the split day.
- Unit splits, stock dividends and spin-offs are not fetched.
