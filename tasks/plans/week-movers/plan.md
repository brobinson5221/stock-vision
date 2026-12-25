# Five-day movers (improvements item 44)

A "Week movers" view on the private page ranks stocks by their move over the stored sessions
(up to five), from `private_price_history`. No database or collector change.

The view holds at most five sessions, so the close before them is not there. The move runs from
the oldest stored session's first half-hour price to the current price, and the page says so.

1. `features/private/week.ts`: the ranking, with `tests/unit/week.test.ts`.
2. `features/private/WeekPanel.tsx`: the 20 biggest gains and 20 biggest falls.
3. Add the view button and panel in `PrivateScreener.tsx`.

Edge cases: fewer than two sessions, history unavailable or from another session, a stock
missing from the oldest session or without a current price (left out and counted).
