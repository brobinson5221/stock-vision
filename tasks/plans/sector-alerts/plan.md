# Sector alert (idea 58)

Phone alert when a whole sector moves more than the owner chooses. The owner agreed
to store the threshold in private storage.

## Behaviour

- One threshold for all sectors, a percent above 0 and at most 50. Empty is off.
- A sector's move is the same as the sector strip (`sectors.ts`): the median change of
  its stocks since the previous session's last collected price. Stocks with an older bar
  now or at the baseline are left out, and a sector with fewer than half of its stocks
  comparable says nothing.
- "Previous close" is what percent alerts use (`private_prices.day_moves`): the last
  stored price of the previous trading day, which the collector names, restated across a
  split. Only bars at most five minutes old count, then and now. A missed day means no
  moves the next day.
- Each sector alerts at most once a day in each direction. A changed threshold does not
  repeat one already sent.
- Quiet hours and the daily limit are the existing ones, and sector alerts share the
  count with price alerts. Price alerts get the room first.

## Steps

Built on percent alerts (`claude/feat/percent-move-alerts`, idea 56).

1. Migration `20261228020000_sector_alerts.sql`: `alert_settings.sector_move` (added to
   `public.private_alert_settings`), table `sector_alert_sent(sector, side, day)`, and
   percent alerts' `due_price_alerts` and `mark_price_alerts` with sectors added.
2. `public_session.py`: the wording in `alert_message`.
3. `AlertsPanel.tsx`: a "Sector alerts" box and save button, read by its own query so an
   unapplied migration only disables that box. Demo data and browser-test fake.
4. Tests: SQL, the message, and browser.
5. README, runbook, tick idea 58.

Both migrations were applied on December 30 ([deployment history](../../deployment-history.md)). A first alert on the
owner's phone is still to be seen.
