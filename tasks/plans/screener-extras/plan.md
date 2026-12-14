# Screener extras: items 18, 10, 2, 8, 9

Browser-only features for the screener, in both builds. One PR each, in this order.
Nothing new reaches a server: no API, Supabase, or collector change, and no new dependency.

## Shared rules

1. Saved settings live in `localStorage` under `stock-vision:<name>:v1`, read through
   `browserStorage()`. A new `useStored(key, clean)` hook (first PR) reads, cleans, and saves a
   value, follows other tabs' `storage` events, and reports a refused save. Every change is applied
   to the value read from storage at that moment, so one tab cannot erase another tab's edit. `clean` turns
   missing, damaged, or oversized data into the default. Replay already prefixes storage keys, so
   made-up tickers stay out of the real settings.
2. `check:public-bundle` stays green, controls work by keyboard, accessible names start with
   their visible text, and the axe tests cover each new state.
3. Each PR updates `README.md`, `AGENTS.md` or the screener instructions, and ticks its item.

## 18. Watchlist groups

- A watched stock can have one group name (at most 30 characters). Saved as
  `{symbol: group}`, separate from the watchlist, so existing watchlists need no migration.
- In "My watchlist" only: a Group column with a text field per row that suggests existing names,
  saved on change, and a "Group" select above the table (All groups, each name, No group).
- Removing a stock from the watchlist drops its group. A group with no stocks disappears, and a
  selected group that disappears falls back to All groups.
- The group filter applies before paging, and picking a group or falling back goes to page one.
- Done when: assigning, filtering, reload persistence, and removal are covered by tests.

## 10. Export to CSV

- "Export CSV" saves every row of the current view with its filters and sort, not only the page
  shown: request pages of 100 until `total` is reached (20 pages at most, and say so if cut off).
- Columns are the ones the table shows, plus the bar time when a row has one. Numbers are raw.
- Text cells starting with `=`, `+`, `-`, `@`, tab, or CR get a leading apostrophe, and cells with
  commas, quotes, or newlines are quoted.
- The button is disabled while exporting and while the table has no rows; a failure says so.
- The private page's file holds real prices and stays on the owner's machine; say so in the README.
- Done when: unit tests cover escaping and paging, and an e2e test downloads a filtered view.

## 2. Dark and light theme

- A button in the header switches between the current dark look (default) and a light one.
  The choice is saved and applied before the first render (no inline script, so the private CSP
  stays unchanged). Hard-coded colors in `styles.css` and `private.css` become variables.
- Done when: axe passes in both themes, including the private stale-price warning, and the owner has approved screenshots of the light one
  before merge.

## 8. Pin and reorder columns

- A "Columns" panel with Move left, Move right, and Pin for each column. No drag and drop.
- Symbol stays first. At most two more columns can be pinned; they sit beside Symbol and stay in
  view when scrolling sideways. A Reset button restores the default.
- Saved separately for the standard table and each change screen. Unknown or missing column keys
  in saved data are ignored or added at the end.
- Pinning is turned off under 40rem wide, so pinned columns cannot cover a phone screen.
- Done when: order and pins survive reload, sorting still works, and axe passes.

## 9. Saved filters

- Save the current search, sector, ranges, and sort under a name (at most 20; the same name
  replaces). Apply or delete from a list.
- Applying on a change screen drops market cap and P/E ranges, and applying a change sort on the
  standard table falls back to symbol order: the same rules as switching views.
- Applying goes to the first page.
- Done when: save, apply, delete, reload, and both cross-view cases are covered by tests.

## Edge cases

- Storage blocked or full: the feature works for this visit and says it wasn't saved.
- The private page reloads data every minute: groups, columns, and filters must not reset.
- A view switch during an export: the export keeps the view it started with.

## Out of scope

Syncing settings between devices, more than one group per stock, and drag and drop.
