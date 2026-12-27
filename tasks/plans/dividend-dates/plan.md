# Dividend dates (idea 69)

The private stock page says the last day to buy a stock to get its next dividend.

## Source, checked December 27, 2026

- **Alpaca** `GET data.alpaca.markets/v1/corporate-actions?types=cash_dividend`
  ([reference](https://docs.alpaca.markets/us/reference/corporateactions-1)):
  ex-date, pay date, amount per share and a special flag. A read with the
  owner's paper account returned announced future dividends, so the free plan
  includes it. It takes the keys the price check already uses.
- **Terms**: the
  [market data agreement](https://files.alpaca.markets/disclosures/library/Alpaca+-+Market+Data+-+Master+Services+Agreement.pdf)
  (dated October 19, 2026), section 6(b), allows an individual personal,
  non-commercial use and forbids redistribution. The list is stored owner-only,
  shown only on the private page, and names Alpaca. Section 20(d) requires
  deleting it if the account is closed. (Read for idea 70, the split warnings.)
- Alpaca does not promise when a dividend appears, and `start` and `end` filter
  on the date it processes the action, which is around the pay date.
- **Finnhub** was not used: its dividend data appears to be a paid feature
  (not confirmed).

## Build

1. `scripts/publish_dividends.py`: fetch the snapshot's stocks' cash dividends
   processed from today to 200 days ahead, keep ex-dates from today on.
2. Migration `20261228000000_private_dividends.sql`: one owner-only row, a
   checked publish function and a view, the same shape as the earnings one.
3. The collector runs it once after the close when `STOCK_VISION_DIVIDENDS=on`:
   a few requests a day.
4. The stock page adds a "Next dividend" line. The buy-by day is the market
   session before the ex-date, from the page's holiday calendar.

## Edge cases and acceptance

- A refused key, timeout, bad status, damaged JSON, an unreadable record of a
  listed stock, too many pages or **no dividends at all** (not believable for
  500 stocks over 200 days) keeps the stored list and logs one fixed word.
- Class shares are matched across Alpaca's dot and the list's dash.
- Once the buy-by session has closed, the page moves to the following dividend.
  Holidays, weekends and early closes count. Past the calendar's years the line
  says "before" the ex-date.
- A missing table (migration not applied), unreadable answer, no stored row or a
  list over four days old each say so on the page. No ticker or key is logged.

## Not covered

- A list or column of upcoming dates across stocks.
- Stock dividends and foreign-currency labelling.
