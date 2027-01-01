# Plan: a stock's typical day (idea 28)

The stock page gets "A typical day": how far the price usually sits from its
first price of the day at each half hour, averaged over full sessions.

## What is stored (checked December 28, 2026, counts and times only)

The sweeps are kept 90 days (about 63 sessions), so no new table, storage, or
collector work is needed. One view reads the stored sweeps. So far 7 sessions
are stored. The first sweep is 9:35, the last is 3:55 PM (none at 4:00), and a
1 PM early close ends at 12:55.

## Build

1. Migration `20261229010000_private_typical_day.sql`: a `security_invoker`
   view `public.private_typical_day(symbol, point, days, move)`.
   - 14 points: 9:35 (point 0), 10:00 to 3:30 (1 to 12), 3:55 PM (13).
   - A session counts only when it is 6.5 hours long, so early closes are out.
   - A price counts only when its bar is no older than 5 minutes at the sweep.
   - A stock's day counts only with all 14 prices, so every point rests on the
     same days and today counts only once the 3:55 sweep is stored.
   - `move` is the average percent from that day's 9:35 price.
2. `typicalDayMath.ts`: read and check the rows; find the best and weakest half
   hour (change between neighboring points).
3. `TypicalDay.tsx` on the stock page under the candles: a line with a dashed
   9:35 level, a sentence naming the best and weakest half hour, the number of
   days, and a table of the 14 values for screen readers and exact figures.
   Below 20 days it shows no line, only "N full days so far; needs 20".
   It always says an average this small can be chance.
4. Made-up rows in `frontend/src/replay/day.ts`, fake view in the browser tests.
5. README, the runbook (apply and undo), and the idea's checkbox.

## Edge cases and acceptance

- Missing view, failed request, or unexpected rows: "unavailable", page intact.
- No rows, or fewer than 20 days: says how many days, draws nothing.
- Early close, missed sweep, stale or null price: that day is left out.
- Gain or loss is told in words and signs, not colour alone.
- Another stock's answer never shows under this one.
- Fits 320px; no new serious accessibility finding.
- anon, non-owner, and one-factor sign-in read nothing.
- The view answers for one stock in under 3 seconds over 63 sessions of 503
  stocks (measured on local Postgres with made-up rows).

## Review

Codex was out of usage on December 28, so Claude reviewed this once itself.

## Not done

No sector or market-wide average, no weekday split (idea 29).
