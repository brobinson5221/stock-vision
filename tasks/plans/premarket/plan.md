# Prices before the open (idea 74)

The private page shows how stocks are trading before 9:30 AM Eastern: the biggest
risers and fallers and your watchlist, each against the previous close. Off until
`STOCK_VISION_PREMARKET=on`.

## Source, checked January 2, 2027

- **Alpaca** `GET data.alpaca.markets/v2/stocks/snapshots?feed=delayed_sip`: every
  exchange, 15 minutes late, many stocks per request, free plan, the keys the
  collector already has. A read returned a latest trade stamped after 4 PM ET, so
  the feed carries extended hours, and a daily bar that ignores those trades
  ([bar rules](https://docs.alpaca.markets/us/docs/market-data-faq#how-are-bars-aggregated)).
  Pre-market itself was not observed (a Saturday).
- **Terms**: as for the [index strip](../index-strip/plan.md): personal,
  non-commercial, no redistribution. Owner-only storage, named on the page.
- **Public.com** was not used: one request per stock, on the sweep's rate limit.
  **Finnhub** free quotes do not promise pre-market prices.

## Build

1. `scripts/publish_premarket.py`: the session's ticker list in requests of 200.
   A stock's price is the close of its latest one-minute bar, only when that bar
   starts on the session's day from 4:00 to before 9:30 ET (minute bars ignore
   odd lots). Its previous close is the daily bar dated the previous session.
   A stock missing either is left out. A failed request publishes nothing; so does
   a fetch with no pre-market bar. Class shares go out with a dot and come back
   with the list's dash.
2. Migration `20261229080000_private_premarket.sql` (not applied): one owner-only
   row, `{day, rows}`, replaced by each fetch, written only through
   `private_prices.publish_premarket`.
3. The collector starts one daemon thread at the start of a session that fetches at
   8:00, 8:15, ... 9:30 ET. A late start fetches once and rejoins the times; a
   start after the open fetches nothing. It never delays the brief or a sweep.
4. Page: a "Before the open" section under the index strip, only for a row dated
   today (Eastern). Says the time of its newest price and that pre-market trading
   is thin. Each stock shows its own price time. Before 9:30, prices that should
   have been replaced are called old, outside the closed list. A stock that splits
   today is named and not ranked. Without the migration or a row there is nothing.

## Edge cases and acceptance

- Holiday, weekend, early close: the thread runs only for a real session.
- After the open the section stays for the day, labelled as before-the-open prices.
- A stale row from an earlier day is hidden, not shown as today's.
- Switch or keys missing: no request, no log line, page unchanged.
- Logs one fixed word per fetch; never a ticker, price, key or exception text.
- Anonymous and non-owner reads fail; the writer can run only the function.

## Cost

3 requests, about 0.5 MB of JSON, 7 times before the open (21 a day against 200 a
minute). No sweep runs then. No new package.

## Not covered

- Live prices (15 minutes late), after-hours prices, volume, history.
