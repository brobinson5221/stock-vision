# Today and five-day sparklines on the private page

The owner chose mockups A and B on December 21. Stored sweeps already hold the
prices (kept 7 days, so at most five or six sessions). No collector change.

## Steps

1. Migration `20261222120000_private_price_history.sql`: owner-only
   `security_invoker` view `public.private_price_history`, one row per symbol of
   the latest stored sweep's session history: `symbol`, `session_date` (latest),
   `cutoff` (latest), `today` (every stored close of the latest session, in time
   order), `week` (closes of the last five stored sessions, at each half hour
   and each session's last sweep), and `week_days` (the session number, 0 first,
   of each `week` value, for the day dividers). RLS on
   `private_prices.snapshot` applies, so only the owner at aal2 reads it.
2. `features/private/history.ts`: parse the rows (anything unexpected gives no
   history), work out the line points and the percent change, and draw the
   two cells.
3. Private page: two extra table columns, "Today" and "5 days", through the
   table's `rowActions`, each with a line, a dashed first-price level, and the
   signed percent with an arrow. The CSV gets the two percents. Load the view
   like `private_fundamentals`: optional, never holds back prices, only the
   newest reload wins, and only when the shown snapshot changes (the payload is
   about half a megabyte).
4. Tests (SQL row choice and access, unit, browser), replay data, public-bundle
   list, README, AGENTS.md, runbook.

## Edge cases

- View not applied yet or failing: the page says the price lines are
  unavailable; prices and the table still show.
- Fewer than two prices for a stock: a dash instead of a line.
- A history from another session than the shown snapshot: "Today" shows a dash.
- Missing closes are skipped, so positions are by stored price, not clock time.
- "Today" starts at the first collected price, not the official open.

## Acceptance

- The owner sees both lines with real prices; anonymous and non-aal2 users read
  nothing; the public build has none of the private code; CI passes.
- The migration is applied to hosted Supabase only with the owner's approval.
