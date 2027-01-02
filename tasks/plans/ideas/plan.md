# Ideas for later

On December 24 the owner answered a list of 87 new ideas: 83 yes, 1 maybe,
3 no. This is the only checklist for them. **Nothing here starts building by
itself**: the owner picks an item when there is time.

Numbers are the idea numbers the owner knows. They are separate from the item
numbers in the [improvements plan](../improvements/plan.md), so write "idea 19",
not "item 19". Sizes (S, M, L) are rough guesses.

Each idea is its own task and PR, claimed first, as in
[Working with another agent](../../../AGENTS.md#working-with-another-agent).
The owner approves each new screen's look before its UI is built. Tick the box
in the PR that finishes it.

## Before you start an item

Pull requests 202 to 222 and the stock page, sector page, news and starter
screen work have merged. Check whether one of them already does part of the
idea.

| Needs | Ideas |
| --- | --- |
| 90 days of price history (PR 206, plus its migration applied) | 19 to 30, 40, 62, 87 |
| Phone alerts (PR 217, switched on) | 38, 54, 56 to 60 |
| Morning email (PR 204) | 55 |
| The stock page | 66, 67; also the natural home for 36 to 38 and 71 to 73 |
| Trading volume (PR 215) | 19 |
| Second price check (PR 210, keys set) | 82 |
| Screen backtest (PR 211) | 30 |
| A free, allowed outside source, checked first | 63 to 76 |

The page already has every stored price of the latest session, but only half-hour
points for the four sessions before it. An idea that needs more than that needs
a new database view, and applying its migration needs the owner's approval.

## Build order

Work down the list unless a need above is not met. Groups 1 to 4 use what is
already stored or kept in the browser.

### 1. Quick wins

- [x] 1 Dividend yield: a column and filter for the yearly payout (S)
- [x] 4 Earnings per share: a column for profit per share over the past year (S)
- [x] 2 Distance from the 52-week high (S)
- [x] 3 52-week range bar in each row (S)
- [x] 5 P/E next to its sector's (S)
- [x] 6 Size bands: one tap for giant, large or smaller companies (S)
- [x] 7 Income list: payers ranked by yield, with a caution on unsustainably high ones (M)
- [x] 80 Explain this number: press a column name for what it is and its source (S)
- [x] 43 Compact rows (S)
- [x] 77 Market clock: open, closed or early close, time left, in your time zone (S)
- [x] 42 Big board mode: full screen, updates by itself (S)

1 to 7 all read the stored fundamentals and add table columns or filters.

### 2. Today's moves

- [x] 16 Biggest recoveries: how far each stock has climbed from today's low (S)
- [x] 10 Turnarounds: down this morning and up now, or the reverse (S)
- [x] 11 Last-hour movers (S; `20261225030000_private_hour_baseline.sql`, applied December 25)
- [x] 12 Strong and weak finishes: ending near the day's high or low (S)
- [x] 15 Steady climbers: rose bit by bit, not in one jump (M)
- [x] 14 First half-hour breakouts (M; `20261225100000_private_opening_range.sql`, applied December 26)
- [x] 13 Gaps that closed: back to yesterday's price (S)
- [x] 17 Day-after list: yesterday's biggest moves and what they do today (S)
- [x] 9 Going against the sector (S)
- [x] 39 How the whole market moved: counts down 3%, 2%, 1% and so on (S; check the market up/down chart, PR 222)
- [x] 18 Near misses: stocks that only just fail your filter (M)
- [x] 8 Several signals at once: on more than one list (M; after the other lists)
- [x] 33 Time machine: a slider over today (M)

"Today's low" and "high" mean the lowest and highest stored five-minute price,
not the exchange's official figures. Say so on screen.

### 3. Watchlist, kept in the browser

- [x] 44 Backup and restore: watchlist, notes, groups and filters in a file (S; do first, so later browser data is included)
- [x] 50 Paste a list of tickers (S)
- [x] 48 Target prices, and how close each stock is (S)
- [x] 51 Look again on a date (S)
- [x] 52 Research checklist: the same few questions for each stock (S)
- [x] 49 How my groups are doing, next to the S&P 500 (S; the S&P 500 figure depends on PR 209 or idea 64)
- [x] 46 Decision journal: write why, get asked 30 days later (M)
- [x] 53 The ones I dropped: how they did after you removed them (M)
- [x] 84 Guess tomorrow: pick up or down and track your score (M)

The watchlist stays in the browser (see idea 47 below), so 44 is what protects it.

### 4. Charts and layout

- [x] 41 Two lists side by side (M)
- [x] 36 Up to five stocks on one chart (M)
- [x] 37 Half-hour candles from the five-minute prices (M)
- [x] 34 Plot any two numbers, one dot per stock (M)
- [x] 35 Market map: colored blocks, you choose what sets the color (M)
- [x] 85 Mystery chart: guess the stock (S)
- [x] 86 Stock of the day (S)
- [x] 32 Home screen you arrange (L; after the lists it would hold)
- [ ] Maybe: 31 Tidier menu, grouping the view buttons (S). Ask before building.

### 5. Longer history

Needs PR 206. It keeps 90 days, about 63 sessions, and the store fills from the
day its migration is applied.

- [x] 24 Drop from the peak in the past 90 days (S)
- [x] 20 Month and three-month movers (S; 90 days is only just enough for three months)
- [ ] 40 Sector calendar: sectors by day, colored by result (S)
- [x] 62 Monthly recap (S; follow the weekend recap email, PR 212)
- [x] 19 Volume surge against the usual by that time of day (M; also PR 215)
- [x] 26 Overbought and oversold (RSI), in plain words (M)
- [x] 27 Quiet before a move: a shrinking daily range (M)
- [x] 21 Sectors gaining strength over several weeks (M; [plan](../sector-trend/plan.md))
- [x] 22 Stocks that move together (M)
- [ ] 23 Pairs that drifted apart (L; after 22)
- [x] 28 A stock's typical day (M; [plan](../typical-day/plan.md), migration `20261229010000` applied January 1, 2027)
- [ ] 29 Weekday patterns, with a warning when likely chance (M)
- [x] 25 What happened after a similar jump or drop (L)
- [ ] 30 Compare two backtests (L; also PR 211)
- [ ] 87 Your year in review (M; 90 days of prices cannot cover a year, so save what it needs as you go or keep longer history)

28, 29 and 25 rest on few examples in 90 days. Show how many.

### 6. Alerts and emails

Phone alerts (ideas 54 and 56 to 60, and the alert marks of 38) were removed from the app in January 2027.

The owner said no to keeping the watchlist on the server for every device (47).
PR 217 stores only the tickers you set an alert on, with their price levels.
These ideas would store more, so **get the owner's OK for the extra storage
when you start each one**.

| Idea | What the server would have to keep beyond PR 217 |
| --- | --- |
| 56 | A percent next to the price levels, for tickers you set an alert on |
| 57 | The watchlist tickers. Smaller choice: only tickers you switch it on for |
| 58 | A sector threshold (no watchlist data) |
| 59 | Two settings: quiet hours and the daily limit |
| 60 | A log of every alert that fired |
| 54 | Your saved filters, which the server would also have to run |
| 55 | The watchlist, for the email. Smaller choice: only tickers with an alert |

- [x] 59 Quiet hours and a daily limit (S; do before adding alert kinds)
- [x] 56 Alert on a percent move (S; [plan](../percent-alerts/plan.md), migration `20261228010000` applied December 30)
- [x] 58 Sector alert (S; [plan](../sector-alerts/plan.md), migration `20261228020000` applied December 30)
- [x] 60 Alert history, and what the stock did next (M; [plan](../alert-history/plan.md); migration `20261228060000` applied December 30)
- [x] 57 Unusual-move alert for watchlist stocks (M; [plan](../unusual-alert/plan.md), migration `20261228100000` applied December 30)
- [x] 55 Watchlist first in the morning email (M; [plan](../watchlist-email/plan.md); live after
  the owner approves storing the watchlist and applies its migration)
- [x] 54 Alert when a stock enters your screen (L; [plan](../filter-alerts/plan.md); migration `20261228140000` applied and the
  collector redeployed December 30; removed from the app January 2027)
- [x] 38 Mark notes and alerts on the chart (M; [plan](../chart-marks/plan.md); migration `20261228060000` applied December 30)

### 7. Upkeep

- [x] 81 Storage gauge: space used and when it would fill (S)
- [x] 83 Look-change tests: screenshots that catch a broken view (M; [how to](../../../README.md#screenshot-checks))
- [x] 78 Status page: last update, what is missing, whether emails went out (M; migration `20261225080000`, applied December 25)
- [x] 79 Weekly private database backup (M; [how to](../../provider-experiments.md#back-up-and-restore-the-history); the Saturday task is created after the merge)
- [x] 82 Price doubt badge when the second source disagrees (M; PR 210; migration `20261227220000`, applied December 27)

### 8. Outside information

Before building any of these, check that the source is free, allows this
personal use, and write what you found in its plan. Finnhub's terms are noted in
the [fundamentals plan](../fundamentals/plan.md).

**Look at 76 before 65 and 74.** The collector already runs close to its time
limit and moves to a smaller Hostless plan on January 1, 2027. More stocks or
pre-market prices add to its work.

- [x] 76 Faster price updates: many prices per request, if the source allows (L).
  Bars take one stock per request. Faster pacing is built and off; see
  [Shorten a sweep](../../provider-experiments.md#shorten-a-sweep).
- [x] 64 Index strip: S&P 500, Nasdaq and Dow funds across the top (S;
  [plan](../index-strip/plan.md); live after the
  [two setup steps](../../provider-experiments.md#turn-on-the-index-strip))
- [x] 65 A short list of extra stocks outside the S&P 500 (M; [plan](../extra-stocks/plan.md); live
  after the [setup step](../../provider-experiments.md#add-stocks-outside-the-sp-500))
- [x] 63 Sales growth, profit margin and debt (M;
  [plan](../company-figures/plan.md); live after the
  [setup step](../../provider-experiments.md#add-sales-growth-profit-margin-and-debt))
- [x] 67 What the company does: description, website, industry (S). Website and
  industry from Finnhub, description from Wikipedia; sources and terms are in the
  [company details plan](../company-info/plan.md). Its migration was applied
  December 27; it shows once the script has run.
- [x] 66 SEC filings linked on the stock page (M; [plan](../sec-filings/plan.md);
  live after the [setup steps](../../provider-experiments.md#turn-on-sec-filings))
- [x] 69 Dividend dates (M; [plan](../dividend-dates/plan.md); live after the
  [two setup steps](../../provider-experiments.md#turn-on-dividend-dates))
- [x] 70 Stock split warnings (M; [plan](../split-warnings/plan.md); live after the
  [two setup steps](../../provider-experiments.md#turn-on-stock-split-warnings))
- [x] 68 Big economic days: Fed, inflation and jobs reports (M)
- [x] 73 Past earnings surprises (M; [plan](../earnings-surprises/plan.md); live
  after the [two setup steps](../../provider-experiments.md#turn-on-past-earnings))
- [x] 72 Analyst ratings (M; [plan](../analyst-ratings/plan.md); live after the
  [two setup steps](../../provider-experiments.md#turn-on-analyst-ratings))
- [x] 71 Insider buying and selling (M)
- [x] 75 Rates, oil and gold (M)
- [x] 74 Prices before the open (L; [plan](../premarket/plan.md); live after the
  [two setup steps](../../provider-experiments.md#turn-on-prices-before-the-open))

## Declined

Do not offer these again.

- 45 Since I added it (price on the day a stock was added).
- 47 Same watchlist on every device.
- 61 Midday email.
