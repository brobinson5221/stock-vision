# Index strip (idea 64)

The top of the private page shows what funds tracking the S&P 500 (SPY),
Nasdaq-100 (QQQ) and Dow (DIA) have done since the previous close.

## Source, checked December 28, 2026

- **Alpaca** `GET data.alpaca.markets/v2/stocks/snapshots?feed=delayed_sip`: every
  exchange, 15 minutes late. A read with the owner's free paper account returned
  all three funds. It takes the keys the price check already uses.
- **Terms**: the same market data agreement as
  [dividend dates](../dividend-dates/plan.md): personal, non-commercial use, no
  redistribution. The figures are stored owner-only, shown only on the private
  page, name Alpaca, and are deleted if the account is closed.
- **Public.com** was not used: the funds would join the sweep and the stock lists.

## Build

1. `scripts/publish_indexes.py`: one request for the three funds, all or nothing.
2. Migration `20261228030000_private_indexes.sql`: one owner-only row.
3. The collector fetches after each passing sweep, from a thread nobody waits for,
   and once, from its own thread, 16 minutes after the close, when `STOCK_VISION_INDEXES=on`.
4. The strip sits under the page header. It says the time of its oldest price,
   "at the close" once the close is in, and that it is old 35 minutes after newer
   prices were due. Before the migration there is no strip.

## Not covered

- The index levels themselves; Alpaca's index data is not in this use.
- A chart, or the strip on the big board.
