# Ideas 119 to 122: email line, printable summary, screen scores, links out

No database change, no new dependency, no new collector setting. Builds on
`claude/feat/compare-backtests` (merged into this branch; it reaches `main` first).

## 119 Economic days in the morning email

1. `scripts/weekly_report.py` holds a copy of the dates in
   `frontend/src/features/private/economy.ts` (the collector image ships no
   frontend). A test reads the TypeScript file and fails if they differ.
2. `build_brief` adds one "Due today:" line per event on the session's date,
   under the "Today:" line, also when there is nothing to compare yet.
3. After the last saved day the email says the dates ran out instead of
   staying silent.

Accept: a line for each kind on its day, two events give two lines, no line on
other days, Python and TypeScript dates equal, every event date is a trading day.

## 120 Printable stock summary

1. A "Print or save as PDF" button on the stock page calls `window.print()`.
2. Print styles (only while a stock page is shown) keep: symbol, name, sector,
   the time of the prices and any stale warning, the three price lines, the key
   numbers with their notes, and the "About" block. Everything else is hidden:
   menus, buttons, the owner's notes, research answers and journal.
3. Paper is always black on white, also from the dark theme.

Accept: a Chromium PDF of the page is one page; private notes are not in it;
printing another view is unchanged.

## 121 Saved screen scores

1. At the top of the Backtest view, a table with one row per saved filter: how
   many stocks matched, their average change, how many rose.
2. Picked on the first stored session within 30 days of the newest one; the
   table names both days and the session count. With less than 30 days stored it
   says "since" the first stored date, never "past month".
3. Uses `backtest()`, so a filter on market cap, P/E or yield says it cannot be
   scored. A filter with any setting this code does not know (the filter ideas
   88 to 92 are adding some) also says so rather than being scored without it.
4. Without a current split list that reaches the picked day nothing is scored.

Accept: never a number computed from today's values for a past day; each
unscorable filter names its reason; no saved filters says how to get one.

## 122 Links out

1. Link buttons on the stock page: investor pages (a DuckDuckGo search for the
   company's investor relations, as no address is stored), Yahoo Finance,
   StockAnalysis, Finviz. The company website stays in "About".
2. Class shares use each site's spelling (`BRK.B`, `BRK-B`).
3. New tab, `rel="noopener noreferrer"`; only the symbol and company name leave
   the page, and only when pressed.

## Tests

Unit tests for each rule above, Playwright tests for the three page changes
including axe and a 320px width, then the repository validation commands.
