# Today's movers and Since last close on the private page

Stored sweeps already hold the comparison prices (kept 7 days). No collector change.

## Steps

1. Migration: owner-only `security_invoker` view `public.private_change_baselines`
   with up to two rows: `movers` (first stored sweep of the latest stored session)
   and `close` (last stored sweep of the session before it). RLS on
   `private_prices.snapshot` applies, so only the owner at aal2 reads it.
2. Private page: load the view like `private_fundamentals` (optional, never holds
   back prices, only the newest reload wins). Use a baseline only when it matches
   the shown snapshot: `movers` same session, `close` an earlier session.
3. Add both view buttons (biggest first) and the movers tiles on "All stocks".
   Each note names the baseline date and time. Keep `sampleChange.ts` public only.
4. Tests (SQL access and row choice, unit, browser), replay data, public-bundle
   list, README, AGENTS.md, runbook.

## Edge cases

- View not applied yet or failing: the change views say comparisons are
  unavailable; prices still show.
- No baseline for a stock, or no price: a dash, sorted last.
- Before today's first sweep: both views compare the previous session's data,
  and the date in the note says so.
- A stock split shows as a large false move; noted, not handled.

## Acceptance

- The owner sees both views with real prices; anonymous and non-aal2 users read
  nothing; the public build has none of the private code; CI passes.
- The migration is applied to hosted Supabase only with the owner's approval.
