# Watchlist pages (ideas 108 to 112)

Approved by Ben on 2027-01-02. Frontend only: no database, collector or hosted change.

1. **Hide a stock (111).** `stock-vision:hidden:v1` holds tickers. A stock page has "Hide this stock";
   a "Hidden" view under My stocks lists them with "Show again", and a line above every view counts them.
   `PrivateScreener` derives `rows` (data rows without hidden) and gives it to every list, board and chart,
   so the market and sector figures leave them out too (stated on the Hidden view). The stock page, journal,
   notes and status keep all rows. Earnings and Gone quiet list symbols from their own data, so they take
   the hidden set. The morning email's list leaves hidden tickers out. The watchlist itself is not changed.
2. **What's new (108).** A view that reads `private_news`, `private_filings`, `private_insiders` and
   `private_analyst_ratings` for the watched tickers (`.in("symbol", …)`), showing items dated in the last
   7 days, and a rating line when the newest month (no older than 45 days) differs from the one before.
   Each source loads, fails and goes stale on its own: "unavailable", "not loaded yet for N stocks" or an
   old-data warning, never "nothing new" for data that is missing. Filings may be switched off.
   The readers move from the stock-page components to `stockRecords.ts` so both use one validation.
3. **My week ahead (109).** One dated list for today and the next 6 days: watched stocks' earnings
   (`private_earnings`), ex-dividend (with buy-by day) and payment days (`private_dividends`), and the saved
   Fed, CPI and jobs days. Says when a source is unavailable, old or does not cover the whole week.
4. **New on your screens (110).** `stock-vision:screen-visit:v1` keeps, per saved filter, which stocks
   matched, with the 30-minute visit rule of "Since last visit". A stock is new when it matches now and did
   not at the last visit: a "New on screen" column and one line naming them. No marks on a first visit, for a
   new or edited filter, or while a figure the filter needs is not loaded. A stock with no price this sweep
   keeps its earlier membership.
5. **My notes (112).** A view with a search box over watchlist notes, journal entries and answers, and
   research answers; matches ticker, company or words. Symbols open the stock page.
6. **Backup.** Hidden tickers and the screen memory join `SECTIONS` in `backup.ts`; restore only adds.

## Acceptance

Unit tests for the rules, Playwright tests for each view including empty, unavailable, stale, damaged
storage, unsaveable storage, focus after a button leaves, axe, and 320px width.
