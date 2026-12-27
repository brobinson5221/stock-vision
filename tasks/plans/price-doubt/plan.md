# Price doubt badge (idea 82)

A stock is marked when Alpaca's close for the same minute differed by more than
1% at its latest check. Builds on the price check from PR 210.

1. `price_check.py`: `compare` also returns `_verdicts`
   (`{symbol, bar_start, differs}` for matched tickers only). The caller pops it
   before logging, so logs stay counts only.
2. Migration `20261227220000`: table `private_prices.price_doubt` (one row per
   symbol), writer-only function `publish_price_check(jsonb)` that inserts
   differing tickers and deletes agreeing ones, never acting on an older minute
   than the stored one, and owner-only view `public.private_price_doubts`.
3. Collector: the existing check thread calls the function once after comparing
   (at most one extra write per five-minute sweep). A failed write logs
   `"store"` with a reason and never touches the sweep.
4. Page: read the view with each reload (newest reload wins). Show a doubt only
   when its minute is inside the shown snapshot's session and not after its
   cutoff. The price cell and `barNote` say "Second source differs", and the
   note above the table explains it while any doubt shows.

## Edge cases

- Unmatched tickers keep their previous state.
- View missing (migration not applied) or unreadable: no badges, prices show.
- Migration not applied but new collector: the write logs `rejected`.
- A doubt from an earlier session never shows.

## Acceptance

- Offline tests for verdicts, the collector write and its failure, the page
  filter and badge, and the SQL function and owner-only read (CI).
- No ticker or price in any log or error text.
- Nothing live changes; applying the migration needs the owner's approval.
