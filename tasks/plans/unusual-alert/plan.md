# Unusual-move alert (idea 57)

Phone alert when a stock the owner switched it on for has moved far more in a day than is
normal for it. **The owner must approve the new storage before the migration is applied:**
one on/off mark per ticker (with its ticker) and the day it last alerted.

## Behaviour

- Per ticker, a box in "Price alerts". A button switches it on for every stock now on the
  watchlist; a stock watched later needs another press.
- The move is the day's move, the same as percent alerts (`private_prices.day_moves`): from
  the previous trading day's last stored price, restated across a split, fresh bars only.
- "Usual" is the stock's median absolute close-to-close move over up to 20 stored sessions
  before today. Alert at 3 times that or more, either direction, once a day per ticker.
- Fewer than 10 stored daily moves, or a usual move of zero: no alert.
- Quiet hours and the daily limit are the existing ones and shared.

Why not the 5-minute flag of idea 12: 3 times the usual 5-minute move happens in a few
percent of sweeps, so nearly every ticker would alert every day.

## Steps

1. Migration `20261228100000_unusual_alerts.sql`: `price_alert.unusual`, `unusual_sent`,
   `usual_moves(day)`, and sector alerts' `due_price_alerts` and `mark_price_alerts` with
   the new side added.
2. `public_session.py`: the wording.
3. `AlertsPanel.tsx`: the box and the watchlist button; hidden until the column exists.
4. SQL, message and browser tests. README, runbook, tick idea 57.
5. A delivered alert goes in chart marks' `alert_log` (`20261228060000`), with level 3.

## Edge cases

- Old collector with the new migration would word the alert as a price level: apply the
  migration only after the collector redeploys.
- A stored day whose bar for the ticker is stale or missing is not bridged: a daily move
  needs both of two neighbouring stored sessions.
- A whole session never stored makes one two-day move; the median barely moves.
- Cost: history is read only when some ticker has the alert on, on the alert thread.

## Acceptance

SQL tests cover: exactly 3 times, just under, down moves, too little history, zero usual,
stale bars, a gap in history, today and old days left out, splits, once a day, quiet hours,
daily limit, switched off. Unit test for the wording; browser tests for the box, the button,
and a database without the column.

## Checked

Codex was out of usage, so this was reviewed by its author once. Measured on local Postgres
with 200 switched-on tickers, 100 with splits, 31 sessions of 503 stocks: the whole due
check takes 2.8 seconds of the publisher's 10. Not measured on hosted Supabase. The rollback
steps in the runbook were not run.
