# Percent move alerts (idea 56)

The owner sets "moves N% in a day" on a ticker, beside the price levels, and gets a phone
notification. The extra storage (one percent per ticker) is owner-approved.

## Design

1. Migration `20261228010000_percent_alerts.sql`:
   - `price_alert.move numeric` (`> 0`, `< 1000`, which also refuses NaN) and `move_sent date`;
     a row needs a level or a percent. A changed percent starts over.
   - `private_prices.day_moves(cutoff)`: each symbol's close and percent change from the last
     stored sweep of the previous session, restated across a split. Shared with sector alerts.
   - `private_prices.alert_room(cutoff, day)`: 0 in quiet hours, else what is left of the daily
     limit (null is no limit). Shared with sector alerts.
   - `due_price_alerts` adds `side = 'move'` rows (either direction, once a day per ticker);
     `mark_price_alerts` records them. Both count against the same daily limit.
2. Collector: word the `move` notification. No new calls.
3. Page: a percent box in "Price alerts". Before the migration is applied the box is hidden and
   price levels keep working.

## Edge cases

- The previous session is the previous trading day, which the collector names. No alert when
  nothing was stored for it, or the symbol's bar is over five minutes old or unusable in either sweep.
- Splits: `split_factor` (split warnings, `20261227233000`) is used when it exists, whichever
  migration is applied first. Without it a split can send one false alert; the runbook says so.
- Exactly N% alerts. A held alert (quiet hours, limit, failed send) goes out at a later sweep only
  if the move is still at least N%; a move never carries into the next session.
- Order: the collector must run this code before a percent is saved, or an old collector words a
  move as a price level. Runbook step: apply the migration after the collector is deployed.

## Acceptance

SQL tests cover each edge case above; a unit test covers the wording; a browser test saves,
lists and removes a percent, and checks the page without the new column.

## Commits and PR

One `feat` commit (migration, collector, page, tests, docs) after this plan, one PR, held until
the coordinator says it is next. Nothing hosted is applied without the owner's approval.
