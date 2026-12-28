# Note and alert marks on a stock's chart (idea 38)

The stock page shows when the owner wrote a note on the stock and when an alert for it
went off. Built on sector alerts (PR 255), which merges first.

## Behaviour

- A new "Daily history" chart on the stock page: one point per stored session, from
  `private_daily_closes` (already applied, up to 63 sessions), saying how many it shows. The existing Today, 5 days
  and candle charts are unchanged: notes and alerts are recorded by day.
- A day with a note has a circle on the line and a day with an alert has a triangle, so
  colour is never the only difference. Under the chart, a list says each mark in words,
  newest first, including marks older than the chart.
- A mark sits on the last charted session on or before its day. A day before the first
  charted session is listed and not drawn.
- Notes are: decision journal entries (`day`), journal answers (`answered`), and the
  watchlist note. The watchlist note had no date, so its date is saved from now on; a
  note written earlier has no mark until it is edited.
- Alerts are: price levels and percent moves for this ticker, and sector alerts for its
  sector.

## Saved data

- Browser: `stock-vision:watchlist-note-days:v1`, `{ticker: {day, note}}`. A mark shows
  only while `note` still equals the saved note, so a stale or restored date never dates
  other words. Cleared with the note and when the stock leaves the watchlist. In the
  backup file.
- Private storage, migration `20261228060000_alert_log.sql`:
  - `private_prices.alert_log(symbol, side, level, day)`, written by a trigger when
    `price_alert.above_sent`, `below_sent` or `move_sent` is set. A trigger, so no alert
    function is redefined. Seeded with the last sent day each level still remembers.
  - Sector alerts are already logged in `sector_alert_sent`.
  - `public.private_alert_log(subject, side, level, day)` joins the two, owner with MFA
    only. No new write access for anyone but the publish owner's insert.

## Edge cases

- Migration not applied: the chart and note marks show, alert marks are absent without an
  error. Any other read failure says alert marks are unavailable.
- Daily closes unreadable, or fewer than two for the stock: the chart says so and the
  list of marks still shows.
- A level changed between an alert being sent and marked: that alert is not logged (the
  mark function already skips it).
- Alerts delivered before the migration are known only by each level's last day.
- One stock's answer never shows under another; a failed reload keeps what is shown.

## Acceptance

1. A journal entry, a journal answer and a dated watchlist note each appear with their
   day and words.
2. Delivered above, below, move and sector alerts each appear once; a repeat mark adds
   nothing; a level reset logs nothing.
3. Another user, MFA-less owner, anon and the writer role cannot read the log.
4. No sideways scroll at 320px, no serious axe findings.
5. Backup saves and restores note dates.
6. Ruff, ty, zizmor, pytest (with the database tests), lint, type check, unit and browser
   tests pass, and the public bundle check passes.

## Steps

1. `chartMarks.ts` (pure) with unit tests; `cleanNoteDays` and saving the date; backup.
2. Migration and SQL tests.
3. The chart and list on the stock page; browser tests; replay demo data.
4. README, rules, idea checklist.

Not live until the owner approves applying the migration, after PR 255's two.
