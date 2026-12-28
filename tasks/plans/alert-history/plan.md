# Alert history (idea 60)

Every alert that went off, and what the stock did next. It sits under "Price alerts" in the
"Alerts" view and needs no new storage: it reads the [chart marks](../chart-marks/plan.md) alert log.

## Behaviour

- Price, percent and sector alerts, newest day first, the newest 500.
- Three moves for each: 1 NYSE session later, 5 sessions later, and the latest finished session.
- Each is measured from the last price collected on the alert's day. The log keeps no time or
  price of the alert itself, and the page says so.
- A sector alert shows the middle stock of the sector as it is today, when at least half of its
  stocks have both prices.
- A session that has not ended reads "not yet". A price that is not stored reads "no stored
  price"; it is never filled from another day. Daily closes go back up to 63 sessions.
- A stored split between the two days is restated, so it does not show as a fall.
- Phone alerts only; emails are not alerts here.

## Going live

Apply `20261228060000_alert_log.sql` as the chart marks plan says, then deploy the private page.
Before that the section says the history has not started. No new migration.

## A new kind of alert

Add its words to `WORDS` in `chartMarks.ts` (and its level's rule in `readAlertLog`), and make
the database log it. The unusual-move alert (idea 57) does not write to the log yet: its
migration has to widen `alert_log.side` and the log trigger.
