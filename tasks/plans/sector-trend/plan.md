# Sectors speeding up or fading (idea 21)

A private "Sector trends" view: each sector's change over the latest 10 sessions
beside the 10 before, so about two weeks against the two before.

## Measure

1. A stock's change over a span is its stored end-of-session price against the
   earlier one, restated for any split with an ex-date after the earlier session
   and not after the later (the rule in `split_factor`).
2. A sector's change is the median of its stocks' changes, as in the heat strip.
   A stock counts only with all three prices (start, middle, end), so both spans
   compare the same stocks. A sector with fewer than half counted is left out.
3. Difference = latest minus previous, in percentage points. Above zero is
   "Speeding up", below is "Fading", even when both spans fell; the page says so.
4. One row for all stocks gives context.

## Which sessions

1. The end is the shown session if its closing sweep is stored, else the session
   before it. The middle is 10 NYSE sessions earlier, the start 20.
2. All three need a full day (`cutoff` within 5 minutes of the close). Otherwise
   the view shows no numbers and names the missing day. Sessions between the
   three are not needed.
3. It reads the newest 22 rows of `private_daily_closes`, only while open. No
   migration and no new stored data.
4. Without readable split records it still shows the medians, with a warning
   that a split in these weeks is not adjusted.

## Acceptance

- Unit tests: both splits directions, ex-date on each boundary day, ticker
  without a price, half coverage, unclassified, partial shown day, early close,
  holiday, missing and early-stopped days, too little history.
- Browser tests: table, not-enough-history message, failed load with retry, axe.

## Going live

A Vercel deploy of the private page. It needs `private_daily_closes` (applied)
and, for split adjustment, `STOCK_VISION_SPLITS=on`. History began about
December 24, 2026, so it fills around late January unless past prices are loaded.
