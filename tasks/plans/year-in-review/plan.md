# Year in review (idea 87)

A "My stocks" view, "Year in review": the stocks you opened most and your best and
worst calls over the past 365 days. Browser only: no database change, no collector work,
nothing new sent anywhere. The store keeps 90 days, so the view saves what it needs as
the owner goes and says how little it covers.

## What is stored today

- Decision journal (`journal.ts`): symbol, day, liked, why, price then. No outcome.
- Up-or-down picks (`guesses.ts`): symbol, session, up, and the move once scored.
- Nothing records which stocks were opened.

## Design

1. `features/private/year.ts` (pure, no DOM):
   - Opened days: `symbol -> [YYYY-MM-DD]`, one per stock per day, newest 366 days kept.
     "Watched most" means days on which the owner opened the stock's page.
   - Call marks: `"SYMBOL|day|price" -> {move, day}`, the latest checked move since the entry.
     The key holds the starting price, so a replaced same-day entry or a restored backup can
     never borrow another call's move. A move is checked only with a current split list that
     reaches back 7 days before the entry's day, and no split of that stock from 7 days before
     that day to the day after: the saved price may be the previous session's, and the
     viewer's calendar may be ahead of Eastern, so a split in that span is ambiguous. Later
     splits are restated with `splitFactor` through the shown session. The price now must be
     from the shown session, not an older bar. An entry that ages past the split list keeps
     its last mark, shown with its date. One never marked in time is counted as not ranked.
2. `PrivateScreener.tsx`: every press that opens a stock page records an opened day (the
   stock of the day shown by itself does not). Call marks are refreshed whenever prices load.
3. `settle` in `guesses.ts` takes the split list and restates the earlier close. A pick stays
   waiting until a current list covers both sessions, so a split can never be saved as a
   crash. Only stocks still listed are scored, because the split list is kept for those.
   GuessPanel's fetch-and-settle effect moves into a hook that the new view also uses.
4. `YearPanel.tsx`: how much it covers (first record to today, "not a full year" until the
   records reach back 12 months); most opened stocks (top 10); journal calls that went the
   owner's way and against (up to 3 each; liked and up, or disliked and down, is their way);
   the up-or-down score and the biggest right and wrong picks (up to 3 each).
5. `backup.ts`: back up opened days (a restore adds missing days) and call marks (a restore
   adds missing ones and takes the newer date for the same key).

Not included: anything about the price on the day a stock was added to the watchlist
(declined), syncing, a practice portfolio, alerts.

## Edge cases

- No records at all; only one kind; window boundary (day 365 in, day 366 out).
- Damaged or hand-edited storage; storage that refuses to save.
- Entry with no price; flat move (neither way); split after an entry; split on entry day;
  missing, slow or old split list; split just before the entry day; a backup holding
  a different same-day call; entry older than the list with and without a mark.
- A stock that left the list; a pick never scored.
- Another tab editing; a second open the same day.

## Acceptance

- The view appears under "My stocks", passes axe in both themes, and works at 320px.
- Every case above has a unit test; the view has a browser test.
- Lint, type check, unit and private browser tests pass.

## Known limits

- A journal entry saved from prices more than a week old, after a failed reload, could miss
  a split in between.
- A pick scored before this change keeps its saved score.
