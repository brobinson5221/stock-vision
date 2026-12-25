# Backtest a screen (item 36)

Question answered: if I had used this screen on an earlier day, how did those stocks do afterwards?

1. View `private_daily_closes`: the last sweep of each of the newest 63 sessions. It works with 7 or
   90 days of retention and does not read `private_price_history`.
2. Screens: a day's 20 biggest gainers or losers (from the previous session), or a saved filter.
3. Buy at the picked session's last collected price; compare with the latest one and with all stocks.
4. No look-ahead: a filter on market cap or P/E is refused, because only today's values are stored.
   Today's stock list and sectors are used, and the page says so.
5. The page always says how many sessions a result covers.

Edge cases: a missing previous session, a missing or stale price (left out and counted), fewer than
two sessions, no matches, and the view not yet applied.

Left out: several start days at once, holding periods, fees, dividends, splits.

![Backtest view with made-up data](screenshot.png)
![The same on a phone](screenshot-phone.png)
