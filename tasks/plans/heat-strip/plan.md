# Sector heat strip (item 5)

The owner approved the look on December 23: one row of sector blocks above the
movers tiles on the private page's "All stocks" view, labelled as S&P 500 sectors,
each with an arrow and a signed percent; pressing one shows only that sector.

## Steps

1. `gaps.ts`: move the "is the last close usable" rules (previous NYSE session, not
   stopped early) into `closeProblem`, used by both screens.
2. `features/private/sectors.ts`: median change since the last close per sector, from
   stocks with a price that is not an `older_bar`, a last close, and a closing bar
   within 5 minutes of the scheduled close. `Unclassified` is left out. Largest rise first. Unit test.
3. `SectorStrip.tsx`: buttons with `aria-pressed`; the arrow and sign carry direction,
   colour only repeats it. Pressing the pressed one clears the filter.
4. `Screener.tsx`: `board` may be a function of the sector filter and its setter, so
   the strip drives the existing Sector filter (counted on the Filters button).
5. Browser test with the axe check at 320px, bundle guard string, README, tick item 5.

## Edge cases

- Baselines loading or unreadable, a missed or early-stopped previous session, or no
  usable stock: no strip (the movers tiles still show).
- The heading names the session and time of the last close.
- A sector with no usable stock has no block. An exact zero has no arrow and no colour.

## Out of scope

No database change. Splits distort a median very little and are not corrected.
