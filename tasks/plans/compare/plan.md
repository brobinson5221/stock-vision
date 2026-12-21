# Compare two stocks (improvement 6)

The owner chose mockups I (market map) and J (against their sectors) on
December 21. The price-over-time mockup (H) is not part of this task: it needs a
new owner-only view of stored sweeps, so it needs the owner's approval first.

## Plan

1. A "Compare" button joins "All stocks" and "My watchlist" in both builds
   (`useWatchlist`). `Screener` takes an optional `panel` that replaces the
   filters, table, and pagination, so search, filters, and sort survive the switch.
2. `features/screener/Compare.tsx` shows two `<select>` lists of symbols,
   then a market map (market cap on a log scale across, P/E up, every loaded
   stock a dot, the two picks as a circle and a square), a P/E histogram, and
   each pick against its sector's median P/E and market cap.
3. The arithmetic (median, bins, positions) is in `compareMath.ts`, unit tested.
4. The private page passes the loaded snapshot rows. The public demo uses the
   movers tiles' sample load, which also runs while Compare is open, with its own
   loading and error messages (opening Compare early must not leave it empty).
   No API, collector, database, or dependency change, and nothing new is saved
   or sent.

## Edge cases

- A missing market cap or P/E: the pick is left off the chart and the page says why.
- P/E below 0 or above 60 sits on the chart edge and in the end bins; the
  printed value is the real one.
- Fundamentals unavailable or no snapshot: the view says so and does not break.
- A picked symbol that leaves the list falls back to the default pick.
- A single-stock sector, the same stock picked twice, 320px width, both themes.

## Acceptance

- Unit tests for `compareMath.ts`; a Chromium test per build, with the axe check.
- No sideways page scroll at 320px; shapes, not colour alone, tell picks apart.
- `npm run lint`, both builds, `check:public-bundle`, and the existing tests pass.

## Commits

One PR: claim and plan; view with tests; docs.
