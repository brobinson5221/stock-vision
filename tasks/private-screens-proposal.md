# Proposal: first screens for the private screener

Status: draft for the owner to react to. Nothing here is built yet.

The private page exists so the owner can screen S&P 500 stocks without paying
for a screener subscription. This proposal picks the first four screens that
make it useful day to day, using only data the project already collects or
already stores.

## What the page has today

The private page (PR #88) reads three owner-only views:

- `latest_private_snapshot`: the newest passing sweep, with each symbol's
  latest one-minute close and the time of that bar.
- `private_reference`: each symbol's company name and sector.
- `private_collector_days`: whether each session collected, missed its start,
  or had an invalid universe.

It reuses the public screener's search, sector filter, price range, sorting,
and paging. Market cap and P/E are always empty on the private page.

Private storage keeps every passing sweep for seven days, not just the
newest one, but no view exposes the older sweeps yet. The collector keeps
only each bar's close and drops volume, open, high, and low.

## Proposed screens

Each screen is a saved set of filters and a sort order, so it opens in one
click. Saving them needs no new data: the presets can live in the page code,
and the watchlist in the browser's local storage.

### 1. My watchlist

- **Shows:** only the tickers the owner adds, with price and bar time.
- **Why:** the first thing to check each day is the stocks already owned or
  being watched, without scrolling 503 rows.
- **Data:** works with today's fields. Needs a small way to add and remove
  tickers, kept in local storage on that browser.

### 2. Today's biggest movers

- **Shows:** the stocks up or down the most since the first sweep of the
  day, as a percent, sorted both ways.
- **Why:** this is the main reason people pay for a screener: seeing what is
  moving right now.
- **Data:** needs one new owner-only view that exposes the session's first
  sweep next to the latest one. The sweeps are already stored. No collector
  change. Pending real data until after the December 11 close.

### 3. Change since the last close

- **Shows:** each stock's percent change from the last sweep of the previous
  session, sortable and filterable by sector.
- **Why:** matches the "day change" number brokerages show.
- **Data:** the same new view, reading the previous session's last sweep,
  which storage keeps for seven days. The first comparison needs two
  collected sessions, so this is pending until after the Monday, December 14 close.
  The last sweep falls shortly before 4 PM ET and is not the official
  closing price, so label it "last collected price".

### 4. Sector price bands

- **Shows:** one sector at a time within a price range, for example
  Technology under $100, sorted by price.
- **Why:** a quick way to narrow 503 stocks to a short list to research
  further.
- **Data:** works with today's fields. It is a preset of the existing sector
  filter and price range.

## Ideas that need data we don't collect

- **Unusual volume** needs volume. The provider returns it, but adding it
  changes the collector and the snapshot schema.
- **Valuation screens** (P/E, market cap, dividend yield) need fundamentals
  from another source.
- **52-week highs and lows** need a year of daily history; storage keeps
  seven days.

## Suggested order

Build screens 4 and 1 first, since they need no new data. Then add the
first-and-previous-sweep view and build screens 2 and 3 together after real
sessions confirm the stored sweeps look right.
