# Screener

Project rules moved from [AGENTS.md](../../AGENTS.md), and binding the same way.
Read them before changing or reviewing `frontend/` or the deployed page.

Start with the [frontend verification](../../README.md#verify-the-frontend).
`frontend/src/App.tsx` composes the page.
For a production change, record the live revision, smoke result, and rollback
target in the [deployment history](../../tasks/deployment-history.md).
That includes a migration applied to the hosted Supabase project; name the
migration file in place of a revision.

Request state lives in `features/screener/`. Preserve cancellation and stale-result guards.
Keep `--mode private` on the private `vite preview` command in `frontend/playwright.config.ts`; Vite 8.4
blocks a second preview with the same project and mode. (`--bypass-lock` is unknown to Vite 8.3.)
Keep the axe accessibility tests in `frontend/tests/` passing; extend them
(`tests/axe.ts` holds the shared check) when a page or state is added, and keep
a control's accessible name starting with its visible text.
The page is a private build of the frontend
(`npm --prefix frontend run build:private`, deployed from
`frontend/private-site/`). Its code lives in `features/private/`. It reads the owner-only views
with the publishable key after TOTP (`aal2`) and never through `/api`. Only
the newest reload may update its data. Old
prices warn with a message that starts "Data is stale." (`market.ts`), only when
the NYSE calendar expects newer ones. Market cap,
P/E, dividend yield, profit per share, sales growth, profit margin, debt to equity and the 52-week range bar come from the optional `private_fundamentals` view: a missing or invalid
view hides those values, never the prices. A column only the private page has, such as "From 52-week high" (`data.ts` computes it), is passed to
`Screener` as `addedColumns`; change screens leave it out. The
change views read the optional `private_change_baselines` the same way, and use a
baseline only when its session fits the shown snapshot (`changes.ts`). The
watchlist lives only in the browser's `localStorage`
(`features/screener/useWatchlist.tsx`, `watchlist.ts`). Keep it out of Supabase, as with its
groups, notes, target prices, look-again dates, research answers, and other browser settings (`useStored.ts`). Add new data the owner
would not want to lose to `SECTIONS` in `backup.ts`; a restore only adds. The two exceptions are the watchlist's
tickers, sent through `private_email_watchlist` only while one device has the morning-email box ticked
(`features/private/EmailWatchlist.tsx`; never read back into a watchlist), and price alerts
(`features/private/AlertsPanel.tsx`): the ticker, levels, percent move and unusual-move mark of each alert are stored through
`private_price_alerts`, which only the owner can read or write; store nothing else there. Its watchlist button stores each watched ticker, on the owner's press only. Keep
focus on a control when an edit removes its row, and keep the
page reset (`resetKey`) when the view switches. Keep
`private-site/vercel.json` free of rewrites and its CSP in step with
`private-site/policy.ts`. Browsing runs in `features/screener/browse.ts`; change it
together with the cases in `tests/fixtures/browse_cases.json`. Keep
`features/private/nyse_calendar.json` equal to the collector's calendar. The market line
(`describeMarket` in `market.ts`) shows times in the viewer's zone; freshness labels stay Eastern. Follow
the [private page runbook](../../tasks/provider-experiments.md#deploy-the-private-screener-page).
"From 90-day high" (`features/private/peak.ts`) restates earlier closes across splits and shows no
figure without a current split list, so stored past prices must stay unadjusted.
The hosted private page is the Vercel Hobby project `stock-vision-private-site`;
record each change to it in the deployment history. It builds only from `main`
(`git.deploymentEnabled` in its `vercel.json`), so branches that carry that rule get no previews. A branch started before it
still previews until `main` is merged into it.
`npm --prefix frontend run replay` plays a synthetic day through the unchanged
private screener (`src/replay/`, dev server only; it prefixes browser storage
keys so its made-up tickers never reach the real watchlist). Its data is made up in `replay/day.ts`; never put recorded
prices or real ticker lists there. The screen reads time only through `Date.now`
and `setInterval`, which replay speeds up, so a change that reads time another
way must keep replay working.
The "Compare" view (`features/screener/Compare.tsx`, arithmetic in `compareMath.ts`)
replaces the table through `Screener`'s `panel` and reads only the rows already
loaded; price over time would need an owner-only view of stored sweeps.
Its words state facts and never say which stock is better.
The "vs S&P 500" and "vs sector" columns (`relativeStrength` in `sectors.ts`) use the heat strip's changes and medians,
so keep one rule for which stocks can be compared.
The watchlist's group table (`GroupMoves.tsx`, arithmetic in `groupAverage.ts`) uses the same changes and median.
The stock page (`features/private/StockPage.tsx`) also replaces the table through `panel`; it opens from the
symbol button (`onSymbol`), reads only loaded data, and closes when the view is switched.
`StockHistory.tsx` draws the stored daily closes with marks for the owner's dated notes (browser) and for delivered
alerts from the optional `private_alert_log` view; its rules are in `chartMarks.ts`, and the list under the chart says
every mark in words.
"Alert history" (`AlertHistory.tsx`, rules in `alertOutcomes.ts`) sits under the price alerts, reads the same log and
daily closes, and shows a move only between stored, finished sessions, restated across a stored split. A new kind of
alert needs its words in `chartMarks.ts` and its rows in the log.
"After similar moves" (`AfterMovesSection.tsx`, rules in `afterMoves.ts`) reads the same daily closes, restates
them for splits, compares finished sessions only, uses no session older than the split list reaches, and counts no outcome that reaches the
move being judged. It always says how many cases it rests on and never calls them a forecast.
`CompanyInfo.tsx` reads the opened ticker's row from the optional `private_companies` view, links only web
addresses, and shows a description only with its `en.wikipedia.org` article link and licence.
`AnalystRatings.tsx` reads the opened ticker's row from the optional `private_analyst_ratings` view.
Under it, `StockNews.tsx` reads the opened ticker's row from the optional `private_news` view and links only `https`.
`StockFilings.tsx` does the same with `private_filings` and links only `https://www.sec.gov/`.
`StockSurprises.tsx` reads `private_surprises`, compares each quarter's figures rounded to the cent, and
says "usually" only with three or more quarters on one side.
`StockInsiders.tsx` does the same with `private_insiders` (read by `insiders.ts`): totals, then the newest
buys and sales.
`Candles.tsx` reads the opened ticker's half hours from the optional `private_day_candles` view and draws only
those from the session on screen; rising candles are hollow and falling ones filled.
The private "Time machine" view (`TimeMachine.tsx`, rules in `rewind.ts`) reads one slot of
`private_day_candles` at a time and feeds the shown rows to the pulse, heat strip and stock blocks. Earlier
times never borrow the latest price or line, or another session's.
The private "Gaps" view (`features/private/GapsPanel.tsx`, rules in `gaps.ts`) uses the change baselines, but only
from the previous NYSE session's close and today's first sweep.
The private "Today" view (`TodayPanel.tsx`) holds lists picked inside it. "Morning reversals" (`reversals.ts`)
compares the day's first sweep and the shown price with the last close, through `openingPrices` in `gaps.ts`.
"First half-hour breakouts" (`openingRange.ts`) reads `private_opening_range`, the range of the sweeps up to 10:00 ET.
"Steady climbers" (`steady.ts`) needs an hour of five-minute prices that end at the shown price.
"On more than one list" (`signals.ts`) asks each list's own rules, counts one fact once (a new high is not also
"near the high"), and names a list it could not work out; add a new list there too.
The private "My page" view (`features/private/HomePanel.tsx`, picks in `home.ts`) shows the picked blocks and
is the opening view once one is picked. Every "Today" list is offered by itself; add one line to `BLOCKS` for a
new view that fits. A block fetches only when picked.
The "Close diary" view (`features/private/DiaryPanel.tsx`) reads `private_close_diary`, one sentence
summary per session that a database trigger writes from the last stored sweeps.
The private "Highs & lows" view (`features/private/HighsPanel.tsx`, rules in `highs.ts`) reads the same price
lines, only when they belong to the shown snapshot; earlier sessions are half-hour samples, and its words say so.
The "Last 5 min" column reads `private_move_baselines` (`features/private/moves.ts`) and uses it only when its
cutoff is the shown snapshot's.
The private "Streaks" view (`features/private/streaks.ts`) reads the same history and counts only
sessions the collector's daily records show as unbroken.
The private "Week movers" view (`features/private/WeekPanel.tsx`, rules in `week.ts`) ranks the
stored sessions' moves from `private_price_history`; it ranks only stocks priced in the oldest one.
The private "Calm or jumpy" view (`CalmPanel.tsx`, rules in `calm.ts`) ranks from the price lines'
half-hour history and needs no view of its own.
The private "My score" view (`features/private/ScorePanel.tsx`, rules in `score.ts`) never scores a missing or
non-positive value: the stock is listed as not ranked. Its words call it the owner's ranking, not advice.
The private "Stock blocks" (`StockBlocks.tsx`, values in `blockValues.ts`) sits under the heat strip and follows its
pressed sector. Its changes come from the same rules as the views that show them, and every block shows its number.
The private "Up or down" view (`GuessPanel.tsx`, rules in `guesses.ts`) takes picks only for a session that has
not opened, scores only sessions whose closing sweep is stored, and keeps the picks in the browser.
The private "Sector" view (`features/private/SectorPage.tsx`, ranking in `sectorRanking.ts`) takes its changes and
median from `sectorMoves`, the heat strip's rule.
The private "Sector trends" view (`SectorTrendPanel.tsx`, rules in `sectorTrend.ts`) takes each stock's change
over two spans of 10 NYSE sessions from `private_daily_closes`, restates splits, and uses the heat strip's median
and half-coverage rule. Never shorten a span to fit the history stored.
The private "Scatter plot" view (`ScatterPanel.tsx`, scales in `scatter.ts`) reads only loaded data. A stock
missing either number is left out and counted, never drawn at zero.
The "P/E vs peers" column and the stock page's P/E lines (`peSector.ts`) count only positive P/Es,
so a loss or a missing value never reads as cheap, and need three of them in a sector.
Names and sectors are kept in the browser for a quarter (fetched again at once for an unknown stock), and market
cap, P/E and the other figures until a newer `fetched_at` is published (`features/private/companyCache.ts`). Sign-out clears both.
The private sparkline columns read `private_price_history` (`features/private/history.ts`),
load on their own so they never hold back prices, and reload only for a new snapshot.
"Since last visit" compares with the prices kept in the browser from the last visit (`features/private/visit.ts`,
saved through `useStored`); it needs no view.
On the stock page, `AlikeStocks.tsx` (rules in `alike.ts`) lists up to five stocks whose daily moves were most like
the shown one's, from the same `private_daily_closes` answer. A move counts only between two consecutive sessions both
collected to their close, never across a listed split, and only within the 88 days the split list reaches. Each is taken
against that day's middle move. Fewer than 30 shared moves, or a missing or old split list, shows the reason instead of a list.

The private "Backtest" view (`BacktestPanel.tsx`, rules in `backtest.ts`) reads `private_daily_closes`
only while open. A screen may use nothing that was unknown on the picked day, and the result always
says how many sessions it covers.
The private "Gone quiet" view (`QuietPanel.tsx`, rules in `quiet.ts`) reads `private_daily_ranges`: half-hour
prices, never the exchange's high and low. Compare only full days collected to the close, never fill a
missing day, and never say a move will follow.
The Volume column reads `private_day_volume` (`features/private/volume.ts`) and shows totals
only when their cutoff is the shown snapshot's.
The "Unusual volume" view (`features/private/surge.ts`) compares a stock only with the same half hour on
earlier full trading days, never with fewer than five of them, and never counts an early-close day as usual.
The private "20-day average" view (`features/private/crosses.ts`) reads the same daily closes and lists
nothing until 20 sessions in a row are stored; never average fewer.
"Dividend payers" in the starter screens (`screens.ts`) leaves out an unavailable yield without saying the
company pays nothing, and its words never call a payout safe.
The private "Removed" view (`features/private/DroppedPanel.tsx`) compares each removed stock's price now with
the one `useWatchlist` saved when Remove was pressed. It never shows a change since a stock was added: the
owner declined that.
The "Economic calendar" view (`features/private/EconomyPanel.tsx`, dates and rules in `economy.ts`) holds
hand-typed official dates. Type only dates read on the Federal Reserve's or BLS's own pages, and never move
`LAST_DAY` past them.
The decision journal (`features/screener/journal.ts`, form and "Journal" view in `features/private/Journal.tsx`)
keeps what the owner wrote in this browser and never drops an entry to make room.
The "second source differs" mark (`withDoubts` in `data.ts`) reads `private_price_doubts` and shows only a
mark whose minute is inside the shown session. No mark never means a price was verified.
The private "Status" view (`features/private/StatusPanel.tsx`, rules in `status.ts`) reads `private_sweep_days` and
`private_emails`; an email counts as missing only from the first recorded day on.
The movers tiles are `MoversBoard.tsx`. The owner picked the market board look on
December 16, and restyles the screens only with their approval of the new look. A view switch clears the table while
it loads, so rows never show under another view's headings. Those views hide
and drop the market cap and P/E ranges, so no hidden filter applies.
The [first screens proposal](../../tasks/private-screens-proposal.md) lists three
screens. The owner chose the watchlist first; build each other screen only
after he approves it.
The owner approved a longer improvements list on December 13; see the
[improvements plan](../../tasks/plans/improvements/plan.md) and its
[checklist](../../tasks/todo.md#task-approved-improvements). Claim each item as its
own task.

The menu's sections are in `menu.ts`; give a new view a place there (one that is missing shows under
Market). The source details sit in a closed "Details" panel, but a warning about stale, failed or
missing data stays outside it, and a reminder count shows on its section's button.

The header's "Light theme" button (`ThemeButton.tsx`) sets `data-theme` on the page. Dark is the
default. Colours are variables in `styles.css`; give each one a value for both themes.

Column order and pins (`ColumnsPanel.tsx`, `arrange` in `csv.ts`) are saved per screen. Symbol stays
first, pinned columns never cover more than the table can spare, and a new column must appear for someone with an older saved layout.

Saved filters (`filters.ts`) are applied by the same rules as a view switch (`applyFilter`): no
range or sort the screen cannot show.

CSV export (`features/screener/csv.ts`, which also holds the table's columns) covers
the whole current view, not only the page on screen. Keep the leading apostrophe on text
that starts like a spreadsheet formula.
