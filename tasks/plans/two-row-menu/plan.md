# Two-row menu and a tighter main page

Ben picked mockup "B2" on December 27. Private page only; no data, API, or storage change.

## Steps

1. `features/screener/menu.ts`: groups views into Market, My stocks, Daily, Practice, Status.
   A view in no group falls into Market, so a new view can never vanish. `useWatchlist` renders
   a row of group buttons (`aria-current`) above the views of the current view's group
   (`aria-pressed`, still the group "Stocks to show"). The current group follows the view; pressing
   a group opens its first view; a one-view group has no second row. Due counts (watchlist,
   journal) also show on the My stocks button, so they stay visible from other groups.
2. One header row in `PrivateScreener`: title, market line and price time with a closed
   "Details" disclosure, then Big board, Backup, Light theme, Compact rows, Sign out as buttons styled as
   plain links: toggles keep `aria-pressed` and Space, Backup stays a disclosure.
   Sign-in screens keep the old header. Replay passes its own title.
3. Explanations move into Details. Everything that reports a problem stays outside it: stale
   prices, old or unavailable fundamentals, failed reload, unavailable price lines, volume, move
   flags, relative strength, the comparison-price note of a change view, and the empty-account note.
4. Market summary: the pulse's chart moves into the "size of moves" disclosure
   ("Today's chart and size of moves"); movers tiles become one line each.
5. Tool row: search (hidden label, placeholder), Filters, Columns, About the columns, Saved
   filters, Export CSV, Reload stocks, and the "Showing" count. Size bands move into Filters,
   whose button already counts the ranges they set.

6. Tests: browser flows open a view through its group, and the screenshot test walks every group,
   including one-view groups, so each view keeps its picture.

## Edge cases

- Snapshot missing, first load failing, and a reload failing after success.
- A due item while another group is open; the count reaching zero.
- Keyboard: focus stays on a group button after pressing it; the watchlist group edit still
  returns focus to "My watchlist".
- 320px wide: no sideways page scroll; targets at least 24px.
- Light theme and compact rows stay remembered and reachable.

## Acceptance

- Every view that was reachable before is reachable, at most two presses away.
- At 1280x800 with the replay day, the first table row is in the first screen.
- Unit test for grouping; browser tests for stale and failed data with Details closed, due
  counts on the group button, keyboard focus, 320px, and axe with Details open.
- Existing tests pass; saved pictures refreshed from the CI artifact.
