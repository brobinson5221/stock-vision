# Stock Vision

Stock Vision is a private stock screener for its owner: a React page that reads
stored prices from Supabase, and a Python collector that writes them. Search by
company or symbol, filter by sector and financial ranges, and sort the results.

To try the screen with made-up data and no account, use
[replay](#replay-a-market-day). The collector is covered by the
[private collector runbook](tasks/provider-experiments.md). See the
[implementation plan](tasks/plan.md) and [task checklist](tasks/todo.md).
The [harness engineering plan](tasks/plan.md#harness-engineering-priorities)
tracks collector log verification, repository navigation, and public data isolation.
Use the [collector log checker](tasks/provider-experiments.md#check-an-exported-collector-log)
to verify a full-session export offline.
Expect an `incomplete` result if a sweep record is missing from the export.
The [December 11 gap analysis](tasks/plans/sweep-gaps/analysis.md) explains why a
missing record points to a log or process problem, not a skipped sweep.
Use the [hosted evidence record](tasks/provider-experiments.md#record-hosted-collector-evidence)
to review a trial's result, worker behavior, and billing evidence. Check the
post-close worker state before enabling the recurring schedule.
The [project review routing](AGENTS.md#review-routing) names six Codex
subagents and explains when to use each one. Start a Codex review in the
repository and ask it to use the matching role.
The [collector reviewer evaluation](tasks/provider-experiments.md#evaluate-the-collector-reviewer)
uses synthetic log summaries to check the reviewer in a fresh Codex session.
The [review and verification plan](tasks/plan.md#review-and-verification-work)
tracks the live collector review, PR template, labels, and deployment history.

The [private intraday pilot](tasks/intraday-pilot-plan.md) uses offline fixtures
to exercise snapshot publication and recovery. The screener shows the source,
bar timestamp, and a stale label when a published snapshot has expired. The
private page starts its warning with "Data is stale." when prices are older than
the NYSE session calendar expects. A sweep's price requests overlap, at a fixed
rate, to stay inside five minutes. Its market cap, P/E, dividend yield, sales growth, profit margin and debt to equity come from Finnhub,
loaded by the hosted collector after each trading day's close (first on December 16); follow the
[fundamentals runbook](tasks/provider-experiments.md#load-market-cap-and-pe-from-finnhub).
See the
[pilot runbook](tasks/provider-experiments.md) to fetch real one-minute bars
locally with the Public Python SDK and Windows Credential Manager. The
[pilot checklist](tasks/intraday-pilot-todo.md) tracks the 500-stock SDK trial
and full-session verification before private screener integration. The
[local session runner](tasks/provider-experiments.md#run-one-trading-session)
records aggregate results every five minutes against a fixed cutoff for each
sweep, even when the collector starts in the following minute.
Use `--single-sweep` to verify one live sweep with the same aggregate metrics.
It waits automatically for a completed minute during the session.
A full session also logs one aggregate
[data-quality record](tasks/provider-experiments.md#read-the-daily-data-quality-record)
that flags missing tickers, unusable prices, and large jumps, with one extra fetch after the close for the last five minutes; `close_checked` says whether it reached the final minute.
The collector asks Public for class shares with a period and stores the manifest's hyphen form.
See the [Windows pilot result](tasks/intraday-pilot-todo.md#task-6--verify-the-live-hostless-pilot)
for the measured 500-symbol baseline.
The [cloud collector plan](tasks/intraday-pilot-plan.md) tracks the transition
to a separate $0 Hostless job and private snapshot access.
The [hosted universe runbook](tasks/provider-experiments.md#validate-the-hosted-pilot-universe)
shows how to import the archived IJR holdings once and run the offline
validation worker with `--validate-universe --stay-alive` before any Public calls.
For one hosted live sweep, use `--single-sweep --stay-alive` and pause the
worker after the aggregate report.
For a full hosted session, use `--stay-alive` with the confirmed session hours
and pause the worker after the final summary.
The [recurring worker runbook](tasks/provider-experiments.md#run-recurring-hostless-collection)
describes the NYSE calendar and how to enable daily collection.
The [collector image smoke check](tasks/provider-experiments.md#verify-the-linux-collector)
runs without a Public credential and reports aggregate synthetic results.
Use its `--stay-alive` option to keep a Hostless smoke worker running after it passes.
The [hosted smoke result](tasks/intraday-pilot-todo.md#task-5--run-the-collector-image-on-hostless)
records the standalone worker verification.

The private page's Earnings view lists which stocks report this week, from
Finnhub, with every date marked as an estimate. It is off until the
[two setup steps](tasks/provider-experiments.md#turn-on-earnings-dates) are done.

The private page's "Economic calendar" view (under Daily) shows a month of Fed rate decisions,
inflation (CPI) reports and jobs reports, and what comes next. The dates are typed into
[economy.ts](frontend/src/features/private/economy.ts) from the Federal Reserve's and the Bureau of
Labor Statistics' public-domain schedules, so nothing is fetched and no setup is needed. They cover
2027. Every view warns from mid-November 2027 that they are ending, and after December 31 the view
says so instead of drawing an empty month. To add a year, add its dates there and move `LAST_DAY`.

## Hosting

For the recurring collector and private S&P 500 screener milestones, see the
[intraday pilot checklist](tasks/intraday-pilot-todo.md).
The [collector runbook](tasks/provider-experiments.md#record-hosted-collector-evidence)
records the first recurring session and its post-close billing.
Passing `@sp500` sweeps can also be saved to an owner-only Supabase schema
once its private setting exists; see
[private storage](tasks/provider-experiments.md#publish-sp-500-sweeps-to-private-storage).
Set `STOCK_VISION_REPORT_RESEND_KEY` and `STOCK_VISION_REPORT_EMAIL` privately to get an email after the week's last
close with how many sweeps were stored each day, counts only ([plan](tasks/plans/weekly-report/plan.md)). The email
address must be your Resend account's own, and the `sweep_counts` migration must be applied first (the hosted
project has it since December 14). The same two settings send a morning briefing at 8:30 AM ET on each trading day: the day's hours and
the last stored session's advancers, decliners, and five largest moves each way. It needs the
`morning_brief` migration; apply it before redeploying the collector. The briefing can list your watchlist's moves
first: apply `20261228040000_email_watchlist.sql` outside market hours (after the splits migration), redeploy the
private page, then tick "Show this watchlist first in my morning email" in "My watchlist" on one device. That stores
the watchlist's tickers in your private storage, and only that device's list is used. A sweep reaches private
storage about three minutes after its bar closes (four to five before December 17); the first real one did on December 14, when 76 of 77 sweeps were stored
and the private page's stale label was checked. The same two settings also send a weekend recap after the
week's last close: advancers, decliners, and the week's five largest moves each way. It needs the `weekend_recap`
migration; apply it before redeploying the collector. After the month's last close they also send a monthly
recap: the month's five largest moves each way and its three best sectors by median stock. It names the days covered
and calls the month partial until every trading day is stored. It needs the `monthly_recap` migration, applied
the same way; until then the collector only logs `monthly_recap` as failed. Changing a
Hostless setting redeploys the collector, so do it before 9:20 AM or after 4 PM ET on a trading day.
A daily task on the owner's PC checks S&P's announcements page and has GitHub open an issue for each new
S&P 500 change ([runbook](tasks/provider-experiments.md#watch-for-sp-500-changes), set up December 17, 2026). A run missed while the PC was off or asleep starts when it is back and waits for the network. It is best effort: read every
effective date in the notice, including additions that start the same day.
`scripts/load_reference.py` writes the SQL that gives the private page its company names and sectors; run it
at setup and before each S&P 500 change ([runbook](tasks/provider-experiments.md#load-company-names-and-sectors)).
Running an older file again leaves newer rows alone, and the secret scan blocks a committed one.
The December 21 names were loaded December 17 and
checked against that day's stored prices ([record](tasks/deployment-history.md)).
Set `STOCK_VISION_HEARTBEAT_URL` to a private Healthchecks.io ping URL and the collector pings it after each passing sweep (and while the market is closed on a weekday); see the
[heartbeat alert runbook](tasks/provider-experiments.md#set-up-the-collector-heartbeat-alert).
With the private `ALPACA_API_KEY_ID` and `ALPACA_API_SECRET_KEY` set, it also
compares a few closes per sweep with Alpaca, and the private page marks a stock
that differed; see the
[price check runbook](tasks/provider-experiments.md#cross-check-prices-against-alpaca).

A stock's page lists up to five stocks whose daily moves were most like it. It needs 30 stored daily moves and a current split list, and
says so until it has both.
A stock's page also shows what it did in the sessions after earlier jumps or drops like its latest one, from the
stored daily closes; it needs the split list and says how many past cases it rests on.

The private page warns about stock splits from the last 90 days and the next 14,
so a split does not read as a huge drop, and the recap emails restate prices
across one. It uses the same Alpaca keys, once the
[two setup steps](tasks/provider-experiments.md#turn-on-stock-split-warnings) are done.

Each stock's private page also says the last day to buy it to get its next
dividend. It uses the same Alpaca keys, once the
[two setup steps](tasks/provider-experiments.md#turn-on-dividend-dates) are done.

The top of the private page shows what funds tracking the S&P 500, Nasdaq-100
and Dow have done since the previous close, 15 minutes late. A second row shows
funds standing in for long interest rates (TLT), oil (USO) and gold (GLD). It uses the same
Alpaca keys, once the
[two setup steps](tasks/provider-experiments.md#turn-on-the-index-strip) are done.
The
[private screener page](tasks/provider-experiments.md#deploy-the-private-screener-page)
does, after the owner signs in with a password and a TOTP code. Closing the tab
signs out, unless "Keep me signed in on this device for 7 days" is ticked with the
code; then that browser opens without either until the 7 days end or the owner
signs out. Only the page enforces the 7 days, so tick it on your own computer only.

The menu has two rows: a section (Market, My stocks, Daily, Practice, or Status), then that section's
views. The data source, update times and column notes are under "Details" below the market line;
warnings about stale or missing data stay on the page. A section's button shows how many reminders
wait in it.
"My page" holds the lists and charts you tick under "Choose what's here"; "Move up" reorders them, and once
something is picked the page opens there. The picks stay in the browser, and only picked lists download their data.
The page keeps a
watchlist of up to 200 tickers in the browser (stored elsewhere only if you add it to the morning email); use Watch on a row, then "My watchlist" (switching views returns to page one). In that view, type a group name on a row and
use "Group" to show one group; group names stay in the browser too, and removing a stock drops its group.
In "My watchlist", "Paste tickers" adds many at once, separated by commas, spaces, or new lines (BRK-B and BRK/B count as BRK.B); it names the
ones the page has no price for and leaves them in the box.
The "Note" field on the same row keeps one line of up to 100 characters per stock, also only in the browser;
it goes into the CSV export, and removing the stock deletes it. The day it was last written is kept beside it,
for the stock page's chart; a note written before that was added has no day until you change it.
The private "Removed" view lists the stocks taken off the watchlist with the price on screen when Remove was
pressed, the price now, and the change since. It keeps the latest 200 in the browser, starting with removals
made after it shipped, and watching a stock again takes it off the list.
Open "Backup" to save the watchlist, groups, notes, target prices, look-again dates, research answers, saved filters, removed stocks, up or down picks, opening page picks, and decision journal to a
file, or restore them from one.
A stock's page asks the same four research questions; the answers stay in the browser, watched or not.
It also has a decision journal: say whether you like the stock and why, and 30 days later the "Journal" view asks
whether you still think so, showing the price then and now. If prices cannot load, the journal and backup still work. Entries stay in this browser, up to 300, and are part of
the backup file. Nothing notifies you; the view's button shows how many are due.
A stock's page also draws "Daily history", one point for each stored session, with a circle on the days you wrote a
note (journal entries, look-back answers, and the watchlist note) and a triangle on the days an alert for the stock or
its sector went off, and lists each one in words. Alert marks need migration `20261228060000_alert_log.sql`, applied
by the owner. Price and percent alerts from before it show only on the last day each was sent.
Under the price alerts, "Alert history" lists every alert that went off (the newest 500), with what the stock did
1 and 5 sessions later and up to the latest finished session, measured from that day's last collected price. A sector
alert shows its sector's middle stock. It uses the same migration.
Restoring only adds what is missing: it never changes or removes what the browser already holds. The file
is read in the browser and sent nowhere. Column layouts, score choices, and the theme are not in it.
The "Alerts" view sets an "at or above" or "at or below" price on a watched ticker, or a percent move in a day, up
or down from the previous session's last stored price. Those alone are stored in
private storage, and the collector sends a phone notification through ntfy.sh when a stored price reaches one, once
you [turn alerts on](tasks/provider-experiments.md#turn-on-price-alerts).
The same view sets one percent for sector alerts: you are notified when a sector's middle stock has moved that far up
or down from the previous close, once a day for each sector and direction. It needs migration
`20261228020000_sector_alerts.sql`, applied by the owner; until then the view says sector alerts are unavailable.
It can also alert on an unusual move: a stock's day move at least 3 times its usual one (the median of its last 20
stored daily moves; at least 10 are needed). Tick the box for one ticker, or press the button to switch it on for
every stock on the watchlist, which stores those tickers. It needs migration `20261228100000_unusual_alerts.sql`,
applied by the owner; until then the box is hidden.
The same view sets quiet hours (Eastern time) and the most alerts in a day, for all these alerts together. A held
alert is sent at a later check only if it is still past its level; a held move only in the same session.
The same view can switch on an alert for each saved filter: your phone is notified when a stock newly matches its
search, sector and ranges over all stocks, whatever its sort. Only a switched-on filter is saved in private storage, with
the stocks it matches, and the browser that switched it on keeps it in step when you save the filter again or delete it.
Stocks that match at the first check after you switch it on are not sent. One alert lists all of a filter's new stocks and counts once against the daily
limit; a stock alerts at most once a day for each filter, and must miss a range by more than 2% before it can count as
new again. A held alert goes out later only in the same session. It needs migration
`20261228140000_filter_alerts.sql`, applied by the owner; until then the view says filter alerts are unavailable.
The "Note" field on the same row keeps one line of up to 100 characters per stock, also only in the browser;
it goes into the CSV export, and removing the stock deletes it.
Extra spaces in a group name are dropped, and a name that matches a built-in choice is listed with "(your group)".
When results shrink under a later page, the table loads the last page that has rows.
Pressing Enter, Tab, or Shift+Tab on a row that leaves the shown group moves focus back to "My watchlist",
as does tabbing from that edit to anything else in the table.
The "Light theme" button in the header switches from the dark look, and the browser remembers it.
The "Compact rows" button beside it shortens the table rows to fit more stocks on screen, also remembered.
Open "Columns" above the table to move columns or pin up to two beside Symbol; a pin holds only
while it fits, and pins are off on a phone-width screen. The browser remembers the layout for the standard table and each change screen,
and the CSV export follows it.
The Volume column is the shares traded so far in the shown session, from the collector's
one-minute bars. It appears once the [volume table](tasks/provider-experiments.md#add-the-volume-column)
is applied, shows a dash for a sweep collected without volume, and cannot be sorted yet.
The "Past-year profit per share" column is the trailing twelve months' earnings per share from the same
Finnhub load as market cap and P/E. A loss shows with a minus sign. The change screens leave it out.

The private page keeps company names and sectors in the browser for a quarter, and market cap, P/E and the other company figures
until a newer set is published, so a refresh does not download them again. Signing out clears them.
Market cap shows in short form, such as $4.91T or $504.07B; sorting, filters, and CSV use the full number.
"From 52-week high (%)" shows how far each price is below the daily fetched 52-week high; a price at or above it shows "At high".
"From 90-day high (%)" is how far each price is below its highest daily close (the day's last collected price) of
the past 90 days, restated across stock splits. It differs from the 52-week figure, which is Finnhub's highest
price of the year. It shows nothing without a current split list (see the split warnings below) or for a stock with
fewer than five saved days, and the page says while the saved days don't reach back a full 90. Press Reload
after loading past days.
When a number filter is on, "Just missed" under the table lists up to ten stocks that fail only
that one filter, by 10% of its limit or less; search and sector still apply.
"Saved filters" keeps the current search, sector, ranges, and sort under a name, up to 20, in this
browser. Applying one on a change screen drops the market cap, P/E and dividend yield ranges.
In "My watchlist" you can give a stock a target price, and the row shows how far the price is above
or below it. Targets stay in this browser and never notify you; price alerts do that.
In "My watchlist" you can also give a stock a "Look again" date. On that day, by your device's calendar,
and until you change it, the stock is listed first and marked Due, and the "My watchlist" button counts it.
"Export CSV" saves every row of the current view with its filters and sort (up to 2,000), with raw
numbers, each row's bar time when there is one, and target prices, look-again dates, group names and notes in "My watchlist". The private page's file holds real prices, so keep
it on your own machine.
The "Compare" view lets you pick two stocks to see their facts and rankings side by side, and see them on a market map of market cap against P/E, on a
chart of how P/E is spread, and against their sector's median. A line chart draws those two and up to three more
as percent change from the same stored session, using one stored price a session. The picks are not saved.
The "Highs & lows" view lists the stocks whose price is above or below every earlier collected
price today, and separately over the stored sessions (up to five), where earlier sessions are compared
at one price each half hour. These are not official highs and lows, and a stock split shows as a false one.
The "Today" view holds lists about the latest session, chosen from a picker inside it. "Biggest
recoveries" lists the 25 stocks that have climbed furthest from their low, which is the lowest stored
five-minute price and not the exchange's official low. A stock that only rose still counts from its lowest price. "Against its sector"
lists stocks up at least 0.5% since the last close while their sector's median stock is down at least 0.5%,
and the reverse. "Morning reversals"
lists up to 25 each way of the stocks that were at least 1% from the previous session's last collected price at
the day's first collected price, and are at least 1% on the other side of it now.
"Past hour" lists the 25 biggest moves, up or down, since the stored sweep closest to one hour before the
shown prices (within 10 minutes), shows both times, and leaves out stocks without a price near either one.
It needs migration `20261225030000_private_hour_baseline.sql`, applied by the owner.
"First half-hour breakouts" lists up to 25 stocks each way now above or below every price collected from 9:35
to 10:00 AM ET, leaving out stocks with fewer than five of those six. It needs migration
`20261225100000_private_opening_range.sql`, applied by the owner.
"Strong and weak finishes" lists up to 25 stocks within a tenth of their range from the high, and 25
from the low, using the same stored five-minute prices. Until the session closes, the page says the day
isn't finished.
"Gaps closed" lists the stocks that opened 2% or more from the last close, as the "Gaps" view counts it,
and have since traded back to it, even if they moved away again.
"Steady climbers" lists up to 25 stocks up 1% or more since their first stored price today that got there
bit by bit: no step over a quarter of the rise, no fall from a high over a third of it, and both halves of
the day adding to it. It needs an hour of stored prices.
"Day after" lists the 20 biggest jumps and drops of the previous session and what each has done since. It reads
`private_daily_closes`, names both days, and shows no list unless both sessions before the shown one were collected to their close.
"On more than one list" shows up to 25 stocks that are on two or more of these lists, the new highs and lows,
the opening gaps or the unusual 5-minute moves at once, most lists first. It names any list it could not count.
The "Week movers" view lists the 20 biggest gains and falls over the last stored sessions (five
at most), from the first half-hour price of the oldest one to now, so it does not include the move
into that session.
"Month movers" and "Three-month movers" list the 20 biggest gains and falls since 30 and 90 calendar days
back, from that day's last collected price, adjusted for stock splits but not for dividends or spin-offs.
They rank nothing until the stored days reach that far back (at most five days short), or while the split
list is missing or over four days old. No migration is needed beyond the daily closes and splits.
The "Calm or jumpy" view lists the ten stocks that swing the most in a day and the ten that swing the
least: each day's highest collected price over its lowest, averaged over up to five stored sessions. It
uses the half-hour prices behind the price lines, and leaves out today until the session closes.
The "Gone quiet" view lists stocks whose daily range has shrunk: the middle day of the last five full
trading days against the middle day of the ten before. It needs 15 full days and the `private_daily_ranges`
view ([how to add it](tasks/provider-experiments.md#add-daily-price-ranges)).
The table's "52-week range" column marks where each price sits between its 52-week low and high, with
the position as a percentage. Both ends come from the daily Finnhub fetch, so a newer price past either end
shows as 0% or 100%.

The "P/E vs peers" column says how far each stock's P/E is below or above the middle P/E of its sector's
profitable companies, and the stock page repeats it. A missing, zero, or negative P/E is never compared,
so a loss does not read as cheap; "Compare" leaves those out too. A sector needs three profitable companies.
In the table, pressing a stock's symbol opens that stock's page: its collected prices today and over the
last five sessions as charts, with its changes, market cap, P/E and ranks. It uses only what the page
already loaded, and "Back to the list" returns to the same view.
Above the numbers, "Half-hour candles" draws the latest session from the collected five-minute prices,
not the exchange's figures: a hollow candle rose and a filled one fell. It needs the
`private_day_candles` view ([how to add it](tasks/provider-experiments.md#add-half-hour-candles)).
"A typical day" averages how far the price sat from its 9:35 price at each half hour and at 3:55 PM,
over the stored full days (early closes are left out), with how many days that is. It shows nothing
until there are 20, and needs the `private_typical_day` view
([how to add it](tasks/provider-experiments.md#add-the-typical-day)).
"About" says what the company does, with its industry and website. The text is shortened from Wikipedia
under CC BY-SA 4.0 and the rest comes from Finnhub
([setup](tasks/provider-experiments.md#add-company-details)).
"Analyst ratings" says how many analysts say buy, hold or sell, month by month, from Finnhub, once
[analyst ratings are turned on](tasks/provider-experiments.md#turn-on-analyst-ratings).
Under that, "News" links up to five recent headlines from Finnhub, which the collector stores after each
close once [news headlines are turned on](tasks/provider-experiments.md#turn-on-news-headlines).
"SEC filings" below it links up to five of the company's newest annual, quarterly and current reports,
once [SEC filings are turned on](tasks/provider-experiments.md#turn-on-sec-filings), and always links its
full list on sec.gov.
"Earnings against expectations" says whether the company usually beats or misses the expected profit per
share, over its last four reported quarters, once
[past earnings are turned on](tasks/provider-experiments.md#turn-on-past-earnings).

"Insider buying and selling" totals the company insiders' buys and sales of the last 180 days and lists the
five newest, once [insider trades are turned on](tasks/provider-experiments.md#turn-on-insider-trades).
A line under the page shows how much of the free 500 MB database is used and where it should level off,
once the `private_database_size` migration is applied.
The "Time machine" view has a slider over the latest session in half hours. At each time it shows how
many stocks were up or down since the last close, the sectors, the stock blocks, and the biggest moves,
from each stock's last collected price in the half hour before. It needs the `private_day_candles` view,
and downloads one half hour at a time, only when you slide to it.
The "Gaps" view lists the stocks that opened 2% or more above or below the previous session's
last close, using the first and last collected prices. It needs `private_change_baselines` too, and shows no
table when the previous session stopped early, today's first sweep is missing, or a day was skipped. A stock
split shows as a large gap.
The "Unusual volume" view lists the stocks that have traded at least twice their usual number of shares
by this time of day, biggest first and 30 at most. Usual is the middle total at the same half hour over up
to 20 earlier full trading days, and it needs 5 of them. It updates every half hour, and needs the
`private_volume_marks` view
([runbook](tasks/provider-experiments.md#add-the-unusual-volume-list)).
The "Close diary" view lists a short written summary of each session: how many stocks rose and fell,
the median move, and the three biggest rises and falls since the previous session's last collected price.
The database writes it from the last stored prices, with no AI service
([runbook](tasks/provider-experiments.md#add-the-close-diary)).
The "Status" view shows when prices last updated, what is missing now, how many price sweeps each of the last
ten sessions saved, and whether the collector's emails went out. The last two need migration
`20261225080000_private_status.sql`, applied outside market hours; emails are recorded only from then on.
The "Backtest" view picks stocks as of an earlier stored session (that day's 20 biggest gainers or
losers, or a saved filter) and shows how they did up to the latest price, beside all stocks. It uses
each session's last collected price and only prices known that day, so filters on market cap or P/E
can't be tested. It reads `private_daily_closes`, covers only the stored sessions, and uses today's
stock list; a few sessions prove little.
The "Streaks" view lists the stocks whose last collected price rose, or fell, 3 or more sessions
in a row. It reads `private_price_history`, which holds five sessions, so it can show at most 4 days
and marks a streak with "+" when it may be longer. A skipped session ends the count.
"Big board" fills the screen, for a second monitor or TV, with the up and down counts and the biggest
moves since the last close. It follows the page's own reload, leaves out stocks with an older last bar,
and greys out with a "Not current prices" warning when prices are stale, from the previous session
during a live one, or the last reload failed; if the comparison prices cannot be reloaded, the tiles go
away instead. It does not stop the screen from sleeping.

A market pulse line at the top of "All stocks" counts the S&P 500 stocks up, down, and unchanged since the
previous session's last close, with a small chart of the up and down counts through the day. The chart counts only
stocks priced at every collection, and needs `private_price_history`. The line hides when a day was skipped or the
previous session stopped early.
"Size of moves" under that line, closed until opened, counts the same stocks by how far they moved: under 1%,
1% to 2%, 2% to 3%, and 3% or more, up and down, plus unchanged.
The "Starter screens" view has five one-tap screens (low P/E and rising, big companies down today, up 3%
or more today, large with a low P/E, and dividend payers). Each shows its exact rule, uses only the loaded rows,
and says why when comparison prices, P/E and market cap, or dividend yields are missing. "Dividend payers"
ranks by yield and marks 6% or more "High, may not last"; an unmarked payout can be cut too. A stock with no
yield from the source is left out, which does not mean it pays nothing.
The "My score" view ranks the stocks by your own choice of how much price move (since the previous session's last
close), P/E and company size matter, and which end of each scores higher. Each row shows the points for each part.
A stock missing something you turned on, including a zero or negative P/E, is listed as not ranked instead. The
choices stay in this browser. It is your own ranking, not advice.
The "Sector" view lists every stock of the sector you pick, ranked by its change since the previous session's last
close, beside the sector's median change and each stock's gap from it in percentage points. Stocks without a
current price or a last close are listed last.
The "Sector trends" view compares each sector's median stock change over the latest 10 sessions with the 10
before and says whether it is speeding up or fading. It reads `private_daily_closes`, restates stock splits from
`private_splits`, and shows no numbers without a current split list or until the three days it compares from
were collected to their close.
The "Scatter plot" view draws one dot per stock, with P/E, change since the last close, price, market
cap or volume on either axis, and says how many stocks are left out for a missing number. Clicking a
dot opens that stock; from the keyboard, pick it in "Open a stock".

The "Mystery chart" view draws one stock's last collected price of each stored session, as changes only, and asks
which of four stocks it is. A button shows its sector. It reads `private_daily_closes`, and the score stays in
this browser (it is not part of the backup file).
The "Up or down" view keeps your guesses: type a ticker and press Up or Down for the next NYSE session that has
not opened. A pick can be changed or removed until that session opens. It is scored from the last collected
price of that session against the one before (`private_daily_closes`), the next time you open the view, and a
stock that ended unchanged counts neither way. A pick whose closing price was never stored is not counted, and a
stock split shows as a false move. The picks stay in this browser and are part of the backup file.
The "Stock of the day" view shows one company's stock page, chosen by the Eastern date, so it is the same all day on
every device and every company gets a turn before any repeats. Adding or removing a company reshuffles the order.
The "20-day average" view lists the stocks whose latest price is on the other side of their 20-day average
from where they ended the previous session. The average covers the 20 sessions before the shown one. It reads
`private_daily_closes`, and shows no list until all 20 are stored with none skipped, or when the previous
session stopped early. A stock split shows as a false crossing.
Above the movers tiles, the "All stocks" view shows one block per S&P 500 sector with the median
stock's change since the previous session's last close; pressing one sets the Sector filter. The strip hides when a day
was skipped or the previous session stopped early, and a block hides when fewer than half its stocks have
current prices.
Under the strip, "Stock blocks" (closed until you open it) shows every stock as a block, grouped by sector, or
only the pressed sector's. "Colour by" picks the change since the last close, today, against the S&P 500 or over
the stored sessions, or the P/E ratio or market cap; each block also shows the number, and "—" marks none.
The table's "vs S&P 500" and "vs sector" columns show how far each stock's change since the last close is above
or below the median stock's, of all of them and of its own sector, in percentage points. The median is not the
cap-weighted index. Once a watched stock is in a group, "My watchlist" also shows each group's average change
since the last close above the table, next to the median S&P 500 stock's. To rank them, sort "Since last close" by
change, with a sector picked for a sector ranking.

"Movers and watchlist" shows the ten biggest moves since the first collected price today beside your
watchlist, measured the same way. The two stack on a narrow screen.

"Since last visit" shows the change from the prices the page showed the last time you had it open, with the biggest
moves as tiles. It is kept only in this browser, prices included, and stays after sign-out. A visit ends after
30 minutes away, so a refresh keeps the same comparison; a stock split shows as a false move.

A "Last 5 min" column shows each stock's change between the last two sweeps, with a ⚡ chip when it is at
least 3 times that stock's usual 5-minute move over the last five stored sessions. It needs the
`private_move_baselines` view ([runbook](tasks/provider-experiments.md#add-the-unusual-move-flags)). "About the columns", under the filters, says what each column on the screen is and where it
comes from; pressing a column name still sorts.

"RSI (14 days)" is a column for the relative strength index, marked overbought above 70 and oversold below
30. It reads `private_daily_closes` and the stock split list, so it shows no column without a current list,
and says so until 15 days are saved. A missed trading day, or a stored day without the stock's price, starts its count again.

The table also draws each stock's collected prices as two lines, today and the last five stored
sessions, with the percent change from the first price. "Today's movers" and "Since last close" use real stored sweeps:
"today" starts from the first collected price (about 9:35 AM ET) and "last close" is the previous session's
last collected price, so neither is the official figure, and a stock split shows as a false move until the
comparison passes it. They need the `private_change_baselines` view
([runbook](tasks/provider-experiments.md#add-the-change-views)). Switching views
clears the table until the new rows load. The two change views show only the price range filter and put
the change next to the symbol in green or red with its sign. The screener looks like a market board
(picked by the owner on December 16): navy, condensed type, and a dense table. On "All stocks" it shows the
seven biggest moves from today's first collected prices as tiles above it (sized by the move on a wide screen,
equal and wrapped on narrow ones). The sector and range filters sit behind "Filters", which counts the ones in use.
Its other saved screens are in an [approved proposal](tasks/private-screens-proposal.md). CI checks that schema against a disposable
PostgreSQL 17 server whose image is pinned by digest; locally, set `STOCK_VISION_TEST_DATABASE_URL` to an
administrator URL for a throwaway server to run those tests, or they skip.
The tests apply the migration as a non-superuser, as hosted Supabase does.
Private storage keeps 90 days of sweeps, about 55 MB of the 500 MB free database; each
publish deletes anything older. A project set up earlier keeps 7 days until it applies
`20261224160000_keep_90_days.sql` ([runbook](tasks/provider-experiments.md#keep-90-days-of-history)).
`scripts/writer_password.py` reads the writer's password at a hidden prompt and
prints only SQL that holds its SCRAM verifier, and the database refuses snapshots dated in the future.
The writer role holds at most five connections, its sessions default to a
10-second statement timeout, and rejected rows never name a ticker in the
error text; a project set up earlier applies the second migration once, as
the runbook's step 1 says.
On the hosted project the writer can reach only the `public` and
`private_prices` schemas and run only the two publish functions; the built-in
`pg_advisory_lock` family stays open to every role, a risk the owner accepted
on December 12, so rotate the writer password if it leaks.
A slow or failing database delays a sweep by at most 15 seconds and never
stops collection.
Use the [offline S&P 500 preparation steps](tasks/provider-experiments.md#prepare-the-sp-500-trial-manifest)
to build the dated ticker list for a separate trial. Choose a new output file
on a local filesystem that supports hard links.
Use the [fixed-session trial steps](tasks/provider-experiments.md#run-the-separate-sp-500-trial)
to validate the hosted setting and run the 503-symbol coverage check.
The [December 9 trial](tasks/provider-experiments.md#december-9-2026-sp-500-trial)
passed 76 of 77 sweeps. Recurring collection can also run on the
S&P 500 with `--recurring --stay-alive @sp500`: each morning it applies the
announced changes in a private setting on their effective date and checks the
result against a checksum pinned in the code, so the December 21 change
switches lists by itself. See the
[S&P 500 recurring runbook](tasks/provider-experiments.md#run-recurring-sp-500-collection). The
[rollout prerequisites](tasks/intraday-pilot-plan.md#hosted-sp-500-refresh-prerequisites)
record the DataHub comparison, the worker disk size check, and the private
storage test. The [hosted storage probe](tasks/provider-experiments.md#verify-the-hosted-membership-storage-probe)
verified read-only access and checksum recovery across four worker starts.
The December 21 rebalance took effect at that
session's open ([record](tasks/deployment-history.md)).
The [604-symbol trial plan](tasks/intraday-pilot-plan.md#604-symbol-trial-plan)
describes the larger-universe capacity test. The December 11 step 0 projection
put 604-symbol sweeps over the five-minute deadline, so the hosted trial day
is skipped.

Stock Vision is for its owner's own use. The public demo (a FastAPI server and a sample screener) was taken offline on
December 21, 2026 and then removed from the repository ([plan](tasks/plans/remove-demo/plan.md)). The private page and the
collector are unaffected.

See the [production deployment history](tasks/deployment-history.md) for live revisions, smoke results, and rollback targets.

## Set up locally

Install Git, [uv](https://docs.astral.sh/uv/getting-started/installation/), and
Node.js 24 with npm. From a terminal:

```sh
git clone https://github.com/brobinson5221/stock-vision.git
cd stock-vision
./scripts/setup.sh
```

[scripts/setup.sh](scripts/setup.sh) runs `uv sync --locked`, installs the
pre-commit and commit-message hooks, and runs `npm --prefix frontend ci` when
Node.js 24 or newer is available. uv follows the Python 3.15 pin in
[.python-version](.python-version) and installs development tools into `.venv`.
The Codex app's local environment and Claude Code cloud sessions run the same
script, so every checkout gets the same locked versions.

## Development loop

For frontend design work, [PRODUCT.md](PRODUCT.md) describes the screener's
purpose, data limits, and open product decisions. Impeccable defaults to a
code-first workflow. Its optional Live mode targets the local frontend entry
point. Agent hook registration and trust are local setup steps.

The [agent toolkit](.agents/toolkit.md) includes project copies of
skills for interactive browser debugging, Dependabot, refactor
planning, and repairing references after file moves. It also has Supabase's two
agent skills for Supabase and Postgres work.

The hand-run Finnhub jobs in `scripts/` take their request retries and command
line from `publish_fundamentals.py`, so change those there.

Start a branch from updated `main` using `<agent>/<type>/<description>`, where
`<agent>` is `codex` or `claude`, for example `codex/feat/sample-screener` or
`claude/docs/share-agent-guidelines`. Descriptions use lowercase letters and digits
separated by single hyphens. Allowed types are `feat`, `fix`, `docs`, `style`,
`refactor`, `perf`, `test`, `build`, `ci`, `chore`, and `revert`.

Run checks from the repository root:

```sh
uv run --locked ruff check .
uv run --locked ruff format --check .
uv run --locked pytest tests
uv run --locked pre-commit run --all-files
uv run --locked python scripts/check_branch.py codex/feat/sample-screener
```

CI also fails on a Python type error from [ty](https://github.com/astral-sh/ty),
which checks for Linux so every machine reports the same errors:

```sh
uv run --locked ty check
uv run --locked zizmor --offline .github
```

Test coverage of `scripts/` is advisory and never blocks a change:

```sh
uv run --locked pytest tests --cov
```

Both are set up in `pyproject.toml`.

Markdown is linted by
[markdownlint-cli2](https://github.com/DavidAnson/markdownlint-cli2) (free, MIT)
as a pre-commit hook and in the Checks job. Its first run downloads the pinned
version, and it never edits files.
[.markdownlint-cli2.jsonc](.markdownlint-cli2.jsonc) lists the disabled rules
and the skipped copied skills. To check every file:

```sh
uv run --locked pre-commit run markdownlint-cli2 --all-files
```

### Secret scan

The repository is public, so [Gitleaks](https://github.com/gitleaks/gitleaks)
(MIT license, free for public and private repositories) blocks private details
before they land. [.gitleaks.toml](.gitleaks.toml) adds patterns for Supabase and
Hostless identifiers, database connection strings with passwords, the writer
password, the owner's user id, long ticker lists, and private snapshot files on
top of Gitleaks' default rules. The file holds patterns only, never real values.
[scripts/gitleaks.py](scripts/gitleaks.py) downloads the pinned release
(v8.30.1, SHA-256 checked) once and runs it for the `gitleaks` pre-commit hook
(staged changes) and the `secrets` CI job (the change's commits, then the whole
history, both blocking). Findings are redacted. Run it by hand with
`python scripts/gitleaks.py history`. Add a new private-detail pattern to
`.gitleaks.toml` with a case in `tests/unit/test_gitleaks_rules.py`; allow a
harmless test value with an allowlist entry there, not by weakening a rule.

Tests cover branch validation, the collector and its tooling, and the private schema.
Format with `uv run ruff format .`.
`.editorconfig` mirrors the Ruff settings in `pyproject.toml` (100-column Python
lines, 4-space Python, TOML and SQL, 2-space frontend and YAML, LF endings), so an
editor that reads it formats the same way. The frontend has no Prettier; ESLint
checks it and `.editorconfig` sets its indentation.
Hooks can change files; review and stage those edits before retrying a commit.

Use `uv add PACKAGE` for runtime dependencies and `uv add --dev PACKAGE` for
development tools. Commit `pyproject.toml` and `uv.lock` together when they change.
The frontend's `npm audit` is clean since Dependabot's bump in PR 124; the
[task checklist](tasks/todo.md) records the check.

## Run the frontend

`npm --prefix frontend run dev` serves the private page. It needs
`VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`, as the
[private page runbook](tasks/provider-experiments.md#deploy-the-private-screener-page)
describes; without a project, use replay.

Previous/Next controls browse 50-row pages and announce result ranges. On narrow screens, focus the table region and
use arrow keys to scroll horizontally; row and column headers stay visible.
Loading, empty, and retryable error states remain available, and late responses
cannot replace current results. Combine a symbol or company search and sector
with minimum or maximum values for price, market cap, P/E, and dividend yield (the
yearly payout as a percent of the price; "Unavailable" when the source gives none). Leave either
bound blank to leave that side open. Enter USD amounts as plain numbers; market
cap also takes K, M, B, or T, such as `400M` or `1.5T`. Changing a filter returns
to the first page. **Clear filters** restores the unfiltered list. Select another
column heading to sort it ascending, or select the active heading to reverse the
order. Unavailable values appear last in either direction. Heading buttons also
work with Enter or Space. Three buttons set the market cap range in one press:
Giant ($200B or more), Large ($50B to $200B), and Smaller (under $50B).
Pressing the same one again clears it.

The line above the data source says whether the market is open, closed, or closing early, and how long
until that changes, with the time in your own time zone. It follows the NYSE calendar, not trading halts.

Views share their number formats (`features/screener/format.ts`) and their
stored-price loader (`features/private/useCloses.ts`); change those there.

## Replay a market day

To try the private screener while the market is closed, run:

```sh
npm --prefix frontend run replay
```

It opens [the replay page](http://localhost:5180/replay.html): the private
screener over a made-up day (60 `SYN` stocks) at 20 times real speed, so a new
snapshot arrives about every 15 seconds. It needs no sign-in, API, or Supabase
project, and it sends nothing to one. The page runs the private screen's own
loading, validation, and freshness code. Add `?at=10:55` to start at an Eastern
time, or `?speed=60` to change the speed. Nothing is published from 11:00 to
11:45, so the stale warning shows. Replay is a development server page only;
the deployed build does not contain it. Its watchlist is saved apart from your
real one. Replay has no stored baselines, so it does not cover movers or
since-last-close.

## Verify the frontend

From the repository root, run:

```sh
npm --prefix frontend run lint
npm --prefix frontend run build
npm --prefix frontend run test:unit
```

ESLint checks TypeScript and TSX, including the frontend's tool configuration
and browser tests. The lint parser uses the TypeScript 6 API alongside the
TypeScript 7 compiler. `build` runs strict TypeScript checking;
`build:private` also writes the deployed page.

Screen behaviour is tested against the private page in
`frontend/tests/private.spec.ts`.

Stop the development servers before running the browser test. On Linux, add
`--with-deps` to the install command if Chromium's system libraries are missing.

```sh
npm --prefix frontend exec -- playwright install chromium
npm --prefix frontend run test:e2e
```

The Vercel project builds only from `main`; branch pushes make no
preview, which saves the Hobby deployment limit. Vercel reads this from the
pushed branch, so merge `main` into older branches to stop their previews.
`test:unit` runs Node's test runner on the browser-side browsing, calendar,
freshness, and data checks. The browsing cases in
`tests/fixtures/browse_cases.json` are the browsing rules.

The browser suite also has an accessibility test that runs the axe checker
(`@axe-core/playwright`, `frontend/tests/axe.ts`) on its main pages, wide and at
320 pixels, and fails on any serious or critical WCAG 2.0/2.1 A or AA problem. The
check finds only what a tool can see, so it does not replace trying the page
with a keyboard. The row buttons are named "Watch SYMBOL" so the spoken name
starts with the visible word.

Leave ports 4174 and 4175 free. Playwright starts and stops a private build on
port 4174 that points at a fake Supabase project answered by the tests, and a
replay server on port 4175. The private tests cover sign-in, the TOTP code and
setup, bar times, missing prices, stale and missed-day labels, a store outage, a
slow older reload that must not replace newer prices, sign-out, paging, filters,
sorting, and that the page never calls `/api` or breaks its CSP. The replay test
checks that nothing leaves the machine. Failed runs retain `trace.zip` under
`dist/e2e-results/`. CI uploads available traces as `browser-failure-traces`.

### Screenshot checks

`frontend/tests/screens.spec.ts` pictures every view over the made-up replay day,
wide and at 375 pixels, plus each of Today's lists, the stock page, the big
board, the opened panels, the light theme, and the sign-in form. The Checks job fails when a picture differs from the one saved in
`frontend/tests/screenshots/`. A new view button in any section is pictured automatically.

The saved pictures are made in GitHub Actions on Linux, never on Windows or
macOS, where `npm --prefix frontend run test:screens` skips them. A failed run
uploads `screenshot-diffs` (expected, actual, and the difference) and
`screenshots` (a fresh set). When the change was meant, or after a Playwright
update, look at the differences, then replace the saved set with the run's and
commit it. Take `RUN_ID` from the failed run's address:

```sh
rm -r frontend/tests/screenshots
gh run download RUN_ID -n screenshots -D frontend/tests/screenshots
```

A removed view leaves its picture behind until this is done.

Make focused Conventional Commits with working code and its tests together.
Use `uv run cz commit` for prompts, or `git commit -m "ci: validate conventions"`.
Separate independently reviewable tooling, feature, and documentation changes.
Update both `AGENTS.md` and `README.md` in each commit. Use the staged diff
to keep agent guidance and user-facing documentation current. A claim commit,
which only adds the `**Claimed by:**` line, is the one exception.
Each PR also ticks its `tasks/` checklist items and fixes any plan lines it
makes out of date; a production change made outside a PR gets a documentation
PR that does the same.

Claude Code implements changes by default and Codex reviews them. If Claude
Code runs out of usage, you can hand the existing branch and PR to Codex.
Use the PR comment and task checklist to find the last pushed commit, check
results, and next step. The [shared workflow](AGENTS.md#working-with-another-agent)
explains how to transfer a claim, assign reviews by who wrote the changes, and
record a self-review when the other agent is unavailable. Run the
`claim-task` skill (`/claim-task` in Claude Code, `$claim-task` in Codex) to check for existing claims,
add the claim line, push the branch, and open the draft PR in one step. The
[PR workflow](AGENTS.md#commits-and-pull-requests) puts review after the draft
opens. Run
`cross-review` (`/cross-review` in Claude Code, `$cross-review` in Codex) to review the other agent's changes
and post the findings as one comment.
Review findings still open after the second round, other than blockers, become
[follow-up tasks](tasks/plan.md#review-follow-ups) instead of more rounds. Start every
branch from freshly fetched `main` and avoid stacked PRs. Use squash
merging with the Conventional Commit PR title; development commits remain
reviewable within the PR. Follow the boundaries in the task checklist.

## GitHub verification

Use the [PR template](.github/pull_request_template.md) to record what changed,
which checks ran, and any hosted verification still pending.
Filter PRs with **Data collector**, **Deployment**, or **Hosted check pending**.
Use Conventional Commits labels such as `feat`, `fix`, and `docs` to filter
by the type of change in the PR title.

The [Checks workflow](.github/workflows/checks.yml) runs locked installation,
Ruff and pytest on pushes and PRs. The same job lists type errors and adds a
coverage table to the run summary; neither one fails the run, and the coverage
step stops after three minutes. The frontend job uses Node.js 24 and `npm ci`
before linting, checking types, building, and running the Chromium browser
test. Download the `pytest-results`
artifact from the workflow run for the JUnit report, including when tests fail.
On PRs it also validates the branch name and every commit in the PR base-to-head
range with Commitizen. The [PR title workflow](.github/workflows/pr-title.yml)
checks Conventional Commit titles.

[Dependabot](.github/dependabot.yml) opens weekly version-update PRs on Mondays
for the frontend npm packages, the uv-managed Python packages, and the GitHub
Actions pins. Minor and patch bumps come as one grouped PR per ecosystem; a
major bump gets its own PR. The commit prefix (`build(deps)`, `ci(deps)`) keeps
titles valid, and the branch check accepts `dependabot/<ecosystem>/...` names.
The [CodeQL workflow](.github/workflows/codeql.yml) scans Python and
TypeScript on pushes and PRs to `main` and every Monday. Results show under
Security > Code scanning and are advisory; nothing requires them to merge.
Both are free only while the repository is public. GitHub dependency review is
not used because it is not free on the Free plan. [zizmor](https://docs.zizmor.sh/) checks the
workflows for security mistakes in the Checks job, and Dependabot waits seven days after a release before it
proposes a version update. Turn on Dependabot alerts
and security updates, and set code scanning to Advanced (not Default setup),
under Settings > Code security; the files alone do not enable them.

The [Docker smoke workflow](.github/workflows/docker.yml) lints the collector
Dockerfile with Hadolint, builds the image, and runs its offline checks on pushes
and pull requests.

To check the local commit range after fetching `origin/main`:

```sh
uv run --locked cz check --rev-range origin/main..HEAD
```

## Troubleshoot and prevent regressions

| Symptom | What to check |
| --- | --- |
| `vite` is not recognized | Run `npm --prefix frontend ci` from the repository root, then retry. If npm omits development dependencies, add `--include=dev`. |
| The dev server stops on a missing URL or key | Set the two `VITE_` settings, or use replay. |
| Port already in use | Playwright needs ports 4174 and 4175 free. |

1. Save the failing command, expected result, and output. In Actions, open the
   failing step and download any pytest report or browser trace
   artifact from that run.
2. Reproduce the failure at the smallest relevant boundary: script, browser, or
   collector image. Record setup or runner failures separately from code failures.
3. Add a focused regression check where coverage is missing. Confirm it fails
   before the fix and passes after it. Extend CI only where coverage is missing.
4. Rerun the applicable checks and inspect Actions for the latest PR commit.

A test must not depend on today's date or on the real S&P 500 change pins, which take
effect on their own dates. Give it a fixed clock or day and its own pins, and read
constants such as `SP500_SOURCE_DATE` from the module instead of copying them.

## Keep plans and checklists current

Plans and checklists live in [tasks/](tasks/), with long plans and their
review history in `tasks/plans/`. A change that is not a PR still counts:
hosted setup, a deploy, a collector switch, a branch cleanup, or an owner
acceptance. After one, open a small docs-only PR that logs it in the
[production deployment history](tasks/deployment-history.md) and updates
the matching checklist and plan, or add the edits to the next open PR for that
task. The work is not finished until that PR is merged. A weekly audit (Mondays,
8:35 AM ET) checks `tasks/` and the deployment history against merged PRs and
opens a docs-only PR only when something is stale. [AGENTS.md](AGENTS.md#keeping-plans-and-checklists-current)
has the full rule and the table of where each fact lives.

The December 13 [improvements plan](tasks/plans/improvements/plan.md) lists the
approved, parked, and denied improvement ideas with their order and cost notes;
its [checklist](tasks/todo.md#task-approved-improvements) tracks each item.
The [ideas plan](tasks/plans/ideas/plan.md) holds the December 24 ideas for later.

## Repository agent guidance

Codex and Claude Code share one set of rules. [AGENTS.md](AGENTS.md) is the
source of truth, and [CLAUDE.md](CLAUDE.md) only imports it. Its `Code Review
Rules` section tells Codex's GitHub review what to flag, and the area rules for
the [screener](.agents/instructions/screener.instructions.md) and the
[collector](.agents/instructions/private-collector.instructions.md) sit in linked
files so that `AGENTS.md` stays under Codex's 32 KiB default limit. `AGENTS.md`
itself holds only what every session needs; its "Read before you start" table
links the rest, which agents open when the task calls for it. Each rule is
stated in one place. Skills live in
`.agents/skills/`, which Codex scans; `.claude/skills/` holds symlinks to the
same folders for Claude Code. Reviewer agents are defined once in
`.codex/agents/` and copied to `.claude/agents/` with
`uv run --locked python scripts/sync_claude_agents.py`. The tests fail if the
symlinks or reviewer copies drift, or if a reviewer is missing from the
routing tables. The `stock-vision-test-gap-reviewer` checks
that each fix or new behavior has a test that would catch it, including a
regression test shown failing before the fix. The read-only
`stock-vision-security-reviewer`, adapted from the MIT-licensed VoltAgent
`security-auditor`, checks changes for leaked secrets, provider credential
handling, public/private exposure, hosted configuration, workflow permissions,
and dependency risk, and labels each finding blocker, should-fix, or nit.
In Claude Code, ask for a reviewer by name, such as "use the
stock-vision-security-reviewer on this diff", or run `/agents` to list them.
In Codex, name the reviewer in the request.

Both agents run the same hooks: Claude Code from `.claude/settings.json`
and Codex from `.codex/hooks.json`, which it loads once you trust the project.
Before an edit, `scripts/agent_hooks.py guard` refuses changes to generated
reviewers, `uv.lock`, `frontend/package-lock.json`, `.env` files,
and `.stock-vision-private/`, and says which command
to use instead. After an edit, `scripts/agent_hooks.py tidy` applies Ruff to
Python files and ESLint to frontend files, and reports anything they cannot fix.
It reports unused imports and variables rather than deleting them, because the
next edit often uses them. Pre-commit and CI still enforce the same checks.

Before a shell command, `scripts/agent_hooks.py hosted` refuses one that would
write to the hosted Supabase project or change Vercel production, such as
`supabase db push`, `supabase migration list --remote`, or `vercel --prod`. A
preview against a loopback database URL is allowed. When you approve a hosted
write, the agent reruns that one write by itself, ending its line with
`# hosted-write-approved`.
The hook catches mistakes; it does not see MCP connector tools, `bash -c`
strings, or scripts. Claude Code's project settings therefore also ask before
the project Vercel server's deploy, promote, rollback, alias, and environment
variable tools and before `gh pr merge`, and deny reading the root `.env` files
with its file tools. These rules do not cover claude.ai connectors, `gh api`, or
a shell command that reads `.env`. In Codex, open `/hooks` once after this changes and trust
the new hook, or Codex skips it.

Claude Code's project settings also declare OpenAI's
[Codex plugin](https://github.com/openai/codex-plugin-cc) (Apache-2.0, pinned to `v1.0.6`), so Claude can
ask Codex for a review. It needs Node.js 18.18 or later on `PATH` and the Codex CLI signed in, and reviews
use your ChatGPT usage. If `/codex:review` is missing, run `/plugin install codex@openai-codex` and then
`/reload-plugins`. The pinned release shares one Codex process per checkout and stops it when any Claude
Code session there ends, so don't close another session in the same folder while a review runs.

[AGENTS.md](AGENTS.md) routes tasks to the checked-in skills and instructions in
`.agents/`; matching guidance can be read directly from those repository-relative
links without personal global copies. Use only the files relevant to the task.
See the [review routing](AGENTS.md#review-routing) and
[collector handoff](tasks/provider-experiments.md#hand-off-a-collector-review)
for when Codex or Claude Code invokes the offline collector reviewer during a PR review.

The [toolkit inventory](.agents/toolkit.md) records source snapshots, licenses,
adaptations, prerequisites, and verification limits. Updates are deliberate:
compare against a named source snapshot, preserve local edits and required support
files, review license/dependency changes, validate references and skill metadata,
then submit focused commits through the normal PR workflow. No automatic sync.

The repository lists three shared MCP servers: Context7 for library documentation,
Vercel for deployments, runtime logs, and errors, and Playwright for opening the app
in a browser, clicking through it, and taking screenshots while working on the UI.
Playwright runs locally through `npx` at a pinned version with an isolated browser
profile (nothing is saved between sessions) and writes screenshots to the ignored
`dist/playwright-mcp` folder; it uses your installed Chrome or downloads a browser
the first time. It needs Node.js 20 or newer. It started with plain `npx` on native Windows in both Codex and Claude Code; if `npx` ever
fails to start there, register a personal override that wraps it in `cmd /c`; see the
[UI tooling plan](tasks/plans/ui-tooling/plan.md#1-playwright-mcp). Claude Code reads them from
`.mcp.json` and asks you to approve them the first time. Codex reads
`.codex/config.toml` once you trust the project. Vercel needs a one-time sign-in:
run `/mcp` in Claude Code or `codex mcp login vercel`. Context7 works without a
key at lower rate limits. The tooling tests fail if the two lists differ in name, address, command, or arguments,
or if a local server stops pinning its package version.

Guidance does not install or authenticate external tools. If Context7 is
unavailable, use official documentation and disclose the fallback.
Web guidance uses bundled references first; its optional networked CLI is not
installed by this repository. Verify skill availability in a fresh Codex or Claude Code session
separately from file/link validation.
