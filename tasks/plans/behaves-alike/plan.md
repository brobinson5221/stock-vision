# Stocks that behave alike (idea 22)

On a stock's page, list the five stocks whose daily moves have been most like it.

## Steps

1. `frontend/src/features/private/alike.ts` (no React): `dailyMoves(days, splits)`
   and `findAlike(days, symbol, splits)`. Idea 23 can reuse `dailyMoves`.
2. Data: the `private_daily_closes` answer the stock page already downloads, and the
   split list the page already holds. No new request, view or migration.
3. A daily move is one close over the previous one, counted only when:
   - the two stored days are consecutive NYSE sessions (a missing day is skipped,
     never bridged);
   - both were collected to their close (today's unfinished session is left out);
   - the stock has a price on both;
   - the stock has no split with an ex-date after the first day and up to the second.
     The move is dropped, not restated, so history that is already split-adjusted
     cannot be adjusted twice.
4. Each move has that day's median move across all stocks subtracted, so a day the
   whole market rose does not make everything look alike.
5. Likeness is the correlation of those figures over the days both stocks have.
   At least 30 shared days are needed; below that the page says how many it has and
   that it needs 30. Only positive likeness is listed, at most five, with the number
   of days both moved the same side of the middle.
6. A new section after "Daily history": likeness, same-way days, and plain notes that
   few days make chance matches likely, and when the split list is missing or old.
7. Tests (unit and browser), private-only strings in `check:public-bundle`, README,
   AGENTS.md review rule, screener instructions, ideas checklist.

## Acceptance

- Made-up data with a known twin lists the twin first.
- A split, a missing session, an early stop and a missing price change nothing but
  the sample size.
- With under 30 shared days, no list, and the reason with both numbers.
- The public build holds none of the new strings.

## State

Code written and type-checked. Not done: unit and browser tests, lint, `check:public-bundle`
strings, screenshot check, screener instructions, ideas checklist, review. Codex was out of usage.
