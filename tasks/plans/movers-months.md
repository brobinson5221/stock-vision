# Movers over one and three months (idea 20)

Frontend only: no migration, no new fetch source. Owner-only views "Month movers"
and "Three-month movers" in the private page.

## Steps

1. Data: `private_daily_closes` (up to 63 stored sessions, each symbol's last
   fresh price) and the stored splits (`private_splits`, fetched 90 days back).
2. Start day: the oldest stored session dated on or after the shown session minus
   30 (or 90) calendar days, accepted only when it is at most 5 days after that
   date. Otherwise say there are not enough stored days yet and since when the
   history runs. Calendar days, not a session count, because storage is pruned
   at 90 days and 90 days can hold as few as 60 sessions.
3. Move: price now against the start day's price, restated by every split with
   start day < ex-date <= shown session (`price * old_rate / new_rate`).
4. No ranking while splits are loading, unavailable, never stored, or older than
   four days (a stale fetch can miss a split), and no start day earlier than the
   split list reaches (91 days before its fetch).
5. A stock with no price now or none on the start day is left out and counted.
6. Show the 20 biggest gains and falls, the start date, and that dividends and
   spin-offs are not adjusted and these are not official closes.
7. Refetch when the snapshot cutoff changes; offer "Try again" on failure.

## Acceptance

- Unit tests cover the start-day window edges, forward and reverse splits, splits
  outside the window and on its edges, missing prices, ties, the 20 cap, and each
  refusal reason.
- Browser tests cover both views, short history, failed loads and retry.
