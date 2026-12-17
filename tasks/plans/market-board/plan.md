# Market board redesign

The owner picked look C of three mockups on December 16 ("Stock Vision redesign" in Figma): a
dark navy board with the day's biggest movers as tiles above a dense table.

## Scope

1. **Colours and type.** Replace the trading-desk values of the theme variables in `styles.css`:
   navy page, raised navy panels, blue-grey dividers, condensed system font
   (`Bahnschrift, "Segoe UI", system-ui`, tabular numbers). Give the light theme matching blue-grey
   values. Every text colour keeps WCAG AA contrast in both themes. No web fonts (CSP).
2. **Header.** A plain title row with the theme button; the amber bar goes. The view buttons become
   one segmented control. Their names, `aria-pressed`, and keyboard behaviour do not change.
3. **Toolbar.** One row: search box, a "Filters" disclosure holding sector, ranges, and "Clear
   filters", then "Saved filters", "Columns", "Export CSV", "Reload stocks". The "Filters" summary
   says how many sector and range filters are on, so a filter is never applied out of sight.
4. **Movers tiles.** Up to seven tiles of the largest absolute change, wider for larger moves, each
   with symbol, signed percent, and price. Public build only, from `sampleChange.ts`, imported only
   by `PublicScreener.tsx`, and labelled as made-up sample changes. Shown on "All stocks" only.
   A list, not buttons. Rows without a change are left out; with none, nothing is shown.
5. **Phone.** At 40rem and below, tiles are two to a row and the toolbar wraps.

## Edge cases

- Tiles ignore the table's search and filters; the label says they cover all sample stocks.
- A failed tile fetch hides the tiles and leaves the table working. A late response after a view
  switch is dropped.
- An invalid range keeps its error message visible even if "Filters" is then closed.
- The private build has no tiles and no new private-only strings in the public bundle.
- Saved filters, column layouts, watchlist, and theme keep their storage keys and data.

## Not in this change

- Tiles from real prices on the private page. The snapshot holds only the latest price; a
  comparison price needs a collector change and a Supabase migration (a hosted write).
- The mockup's "Today" column and bars on the standard table.

## Done when

- Browser tests cover the tiles (order, signs, labels, hidden on other views, failed fetch), the
  filter count, and axe in both themes on wide and phone widths.
- Existing tests pass, changed only where a control moved inside "Filters" or where they assert the
  old page colours.
- The owner has approved screenshots of the dark and light board before merge.
