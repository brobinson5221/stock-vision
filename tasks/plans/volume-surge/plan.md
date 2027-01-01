# Unusual volume for the time of day (idea 19)

## Why a new table

`day_volume` keeps one row per session, replaced by every sweep, so it cannot say what
a stock had traded by 11:00 on an earlier day. Nothing stored can rebuild that, so the
history starts when the migration is applied.

## Steps

1. Migration `20261228210000_private_volume_marks.sql`:
   - `private_prices.volume_mark (session_date, mark time, cutoff, volumes jsonb)`, primary key
     `(session_date, mark)`, owner-only read through `public.private_volume_marks`.
   - A trigger on `day_volume` copies a sweep's totals when its Eastern cutoff is within
     5 minutes after a half hour (10:00 to 16:00). The first copy per mark wins. Rows older
     than 35 days are deleted. The collector and `publish_volume` are unchanged.
2. `features/private/surge.ts`: read the newest mark of the shown session, then that mark's
   rows. Usual = median of the same stock's totals at the same mark over up to 20 earlier
   sessions that did not close early. Needs 5. A stock is listed at 2 times usual or more,
   biggest first, 30 at most.
3. `SurgePanel.tsx`: new "Unusual volume" view in the Market section.
4. Tests: node unit tests for the rules, SQL tests for the trigger and access, browser tests
   for the states, and the replay fixture.

## Edge cases

- Fewer than 5 earlier full sessions: say how many there are so far.
- Before the first mark (10:00), or a session with no mark yet: say so.
- A missed half-hour sweep: the newest stored mark is used and its time is shown.
- Early-close days are never part of the usual. On one, the page says trading is usually thin.
- A stock with no total today or fewer than 5 earlier totals is not ranked, and the count is shown.
- A usual of zero is not ranked.
- A recent stock split changes share counts, so the row shows the split note.
- Public.com's volume may not cover the whole market. Both sides of the ratio come from the
  same source, and the page says so.

## Going live

Apply the one migration outside market hours (owner approval). No collector redeploy.

## Done when

The view lists the right stocks from synthetic data, every state above has a test, and the
repository checks pass.
