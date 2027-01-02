# Extra stocks outside the S&P 500 (idea 65)

Up to ten tickers the owner chooses, collected and shown beside the S&P 500. Off until
`STOCK_VISION_EXTRA_SYMBOLS` is set ([setup](../../provider-experiments.md#add-stocks-outside-the-sp-500)).

## How it works

- Each sweep asks Public for the extras after the pinned list, in the same paced run. One that
  fails has no price; only a rate limit fails the sweep, as it does for a listed stock.
- The pin, checksum, coverage rule, pass or fail, and data-quality record cover the S&P 500 only.
- Published rows and volumes include the extras, so no migration is needed. The jobs that read
  the snapshot's tickers (fundamentals, news and the rest) pick them up when they are on.
- An extra has no name and sector row. It shows as its ticker under "Unclassified", and stays out
  of the market pulse, big board and "vs S&P 500" median. The emailed recaps' up and down counts
  and top movers do include it.

## Source

Public's Individual API, already used for the list, is free for personal, non-commercial use and
allows no redistribution
([agreement](https://public.com/disclosures/individual-api-program), read January 2, 2027). Its
limit is 10 requests a second; the collector stays under 4 at its default pace.

## Cost

Ten extras add 10 paced requests, about 2.8 seconds at the default pace, to a sweep of about
154 seconds with a 300-second limit. Memory grows by about 2% (ten more responses on 503), and the
one child process already holds them all at once. Neither has been measured on the hosted worker.

## Not done

- No names or sectors for extras. Loading a reference row for one would count it as an S&P stock.
- No past prices for them; the history starts on the day they are added.
