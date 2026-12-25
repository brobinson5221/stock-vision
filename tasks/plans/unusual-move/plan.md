# Unusual-move flag (item 12)

The owner approved the look on December 23: a "Last 5 min" column after Price with
the signed percent and an amber outlined chip "⚡ N.N× usual" when the move is at
least 3 times that stock's usual 5-minute move over the last five sessions. The owner
chose the five-session baseline on December 23.

## Steps

1. New migration `private_move_baselines.sql`: a `security_invoker` view with one row
   per symbol: `cutoff` (the latest snapshot), `move` (percent change of the latest
   sweep from the one before it), `usual` (median absolute move of the earlier pairs
   in the last five stored sessions), and `samples`. A pair counts only within one
   session, with cutoffs 3 to 7 minutes apart (so a missed sweep is no 5-minute
   move) and both bars no older than 5 minutes at their cutoff. Granted to
   `authenticated` only. Extend the SQL test.
2. `features/private/moves.ts`: validate the rows; flag when `usual > 0`,
   `samples >= 50`, and `|move| >= 3 * usual`. Unit test.
3. `PrivateScreener.tsx`: load it like the price history (again only for a new
   snapshot or after a failure), and use it only when its `cutoff` is the shown
   snapshot's. Add the column and footnote.
4. Replay data, a browser test with the axe check, README, the runbook section for
   applying the view, tick item 12.

## Edge cases

- View missing (before the migration is applied) or unreadable: no column, one line
  saying the flags are unavailable. Prices are unaffected.
- No pair for the latest sweep (first sweep of the day, missed sweep, old bar): "—".
- Too little history or a usual move of zero: the percent shows without a chip.
- A stale snapshot keeps the page's stale warning; the column is from that snapshot.

## Rollout

Applying the migration to hosted Supabase needs the owner's approval. The page is
safe to deploy first.
