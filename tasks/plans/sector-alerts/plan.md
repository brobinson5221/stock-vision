# Sector alert (idea 58)

Phone alert when a whole sector moves more than the owner chooses. The owner agreed
to store the threshold in private storage.

## Behaviour

- One threshold for all sectors, a percent above 0 and at most 50. Empty is off.
- A sector's move is the same as the sector strip (`sectors.ts`): the median change of
  its stocks since the previous session's last collected price. Stocks with an older bar
  now or at the baseline are left out, and a sector with fewer than half of its stocks
  comparable says nothing.
- No previous-session baseline (missed day, or collection stopped before the last
  sweep): no sector alerts that day.
- Each sector alerts at most once a day in each direction. A changed threshold does not
  repeat one already sent.
- Quiet hours and the daily limit are the existing ones, and sector alerts share the
  count with price alerts. Price alerts are checked first.

## Steps

1. Migration `20261228020000_sector_alerts.sql`: `alert_settings.sector_move` (added to
   `public.private_alert_settings`), table `sector_alert_sent(sector, side, day)`,
   functions `due_sector_alerts(prior_close)` and `mark_sector_alerts(delivered)`.
   It leaves `due_price_alerts` alone, because percent alerts (idea 56) replace that.
2. `publish_snapshot.py`: the two calls. `public_session.py`: the collector passes the
   previous session's close from its calendar and sends after the price alerts. A
   failure in either kind does not stop the other or the sweep.
3. `AlertsPanel.tsx`: a "Sector alerts" box and save button, read by its own query so an
   unapplied migration only disables that box. Demo data and browser-test fake.
4. Tests: SQL (threshold edges, half rule, stale bars, missed day, once a day, quiet
   hours, shared limit, permissions, bad values), Python (send, failure, unavailable,
   previous close over weekends, holidays, early closes), browser (save, reject, fail).
5. README, AGENTS.md if a rule is needed, tick idea 58.

Not live until the owner approves applying the migration and the collector redeploys.
