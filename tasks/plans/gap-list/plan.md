# Gap-up and gap-down list (item 13)

The owner approved the look on December 23: a "Gaps" view button on the private
page, two tables, "Gap up (n)" and "Gap down (n)", with the columns Symbol, Last
close, Opened, Gap, Now, Since open, and "· gap filled" after Since open.

## Steps

1. `features/private/gaps.ts`: pure function `findGaps(rows, open, close)` that takes
   the loaded rows and the `movers` and `close` baselines. Gap is
   `(opened - lastClose) / lastClose`. A stock is listed when the unrounded gap is at
   least 2% either way, largest first. The gap is rounded to 10 decimals before that
   comparison, so exactly 2% (for example 10.00 to 10.20) is listed; unit tests
   cover exactly +2% and -2% and moves just under. "Since open" is `(now - opened) / opened`.
   Filled means now is at or below the last close (gap up), or at or above it (gap
   down). Unit test in `tests/unit/gaps.test.ts`.
2. `features/private/GapsPanel.tsx`: the panel, shown through `Screener`'s `panel` like
   Compare. Two tables with captions inside focusable `table-scroll` regions, signed
   percentages with the gain and loss classes, and an empty-list sentence per table.
3. `PrivateScreener.tsx`: add the `gaps` view button and pass the baselines chosen by
   `baselineFor`. `baselineFor` accepts any earlier session for `close`, so the gap
   list also requires it to be the NYSE session just before the snapshot's, found with
   the checked-in calendar (`sessionOn` in `market.ts`, walking back a day at a time).
   Otherwise, or past the calendar's years, the view says it has no last close for the
   previous session and shows no table. Unit tests cover a missed day, a weekend, and a
   holiday.
   Both baselines must also come from the right end of their session. The last close's
   cutoff must be within 5 minutes of that session's scheduled close (the freshness
   rule's `cutoff >= close - INTERVAL`, early closes included), and the opening price's
   cutoff must be the first scheduled sweep (no later than 5 minutes after the open;
   `GRACE` stays a freshness-message rule only). Each stock's own bar is checked too:
   its `bar_end` must be within 5 minutes before the sweep's end in both baselines
   (before the scheduled close for the last close), or the stock is left out, so
   `readBaselines` keeps `bar_end`. Tests cover a missing 9:35 sweep and an old bar in a
   passing sweep. If either
   fails (collection stopped early or started late), the view says which and shows no
   table. Unit tests cover a previous session that stopped at midday followed by a
   fresh opening sweep, an early-close day, and a late first sweep.
4. Playwright case in `tests/private.spec.ts` (with the axe check, at 320px too), add
   the new private-only strings to `check:public-bundle`, update `README.md` and
   `AGENTS.md` if they list the views, and tick item 13.

## Edge cases

- Baselines loading, unreadable, or not fitting the session: say which, show no table.
- A stock with no current price or missing from either baseline is left out.
- The note names when "Opened" was collected and which session "Last close" is from,
  so a late start or a missed day is visible. It says these are first and last
  collected prices, not the official open and close.
- A stale snapshot keeps the page's existing stale warning above the panel.

## Out of scope

Stock splits show as large gaps, as they already do in the change views. No CSV
export, filters, or Watch buttons in this view. No database change.

## Acceptance

Unit and Playwright tests pass, lint and both builds pass, `check:public-bundle`
passes, and the page matches the approved mockup at desktop and 320px.

## Commits and PR

One PR: claim, then logic with its unit test, then the view with its browser test
and docs.

## Review record

Codex reviewed this plan three times on December 23. All findings (missed session,
exact 2% threshold, early stop, missed opening sweep, old bars) are taken in above;
the last two were not re-reviewed because of the three-round limit.
