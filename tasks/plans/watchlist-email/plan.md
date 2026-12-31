# Watchlist first in the morning email (idea 55)

**Needs the owner's OK before going live:** it stores the whole watchlist's tickers in
private storage. Today only alert tickers and levels are stored.

## Design

1. Migration `20261228040000_email_watchlist.sql`:
   - one-row table `private_prices.email_watchlist(id, device uuid, symbols text[])`,
     at most 200 valid tickers, owner with MFA only, through the view
     `public.private_email_watchlist`;
   - `morning_brief(day)` is replaced to add `watch`: each saved ticker with its close and
     change between the same two sweeps as the market lines (`change` null when it cannot
     be compared), biggest gain first. It applies `split_factor`, as the recaps do.
2. `build_brief` puts "Your watchlist:" above the market lines. With no `watch` key
   (migration not applied) or an empty one, the email is unchanged.
3. Private page, "My watchlist": a checkbox "Show this watchlist first in my morning
   email", off by default. One device supplies the list, so two devices never overwrite
   each other and nothing is copied back to any device (idea 47 stays declined).
   - On: keep a random id in this browser and upsert `{device, symbols}`.
   - While on: on each load and watchlist change, update the row `where device = id`.
     No row matched means another device took over, or it was switched off: clear the id.
   - Off: delete the row `where device = id`.
   - Writes are sent one at a time, in order, so an older list never lands last.

## Edge cases

- Migration unapplied: collector unchanged; ticking the box says it could not be saved.
- A failed update keeps the box ticked, says so, and retries on the next load or change.
- Empty watchlist while on: saved as empty; the email has no watchlist section.
- Watched ticker with no price in either sweep, or gone from the list: named as not compared.
- No earlier session to compare: the email is as before.

## Done when

- [x] SQL, Python, and browser tests cover the cases above.
- [x] Lint, types, unit, SQL, and browser checks pass.
- [x] README and the collector instructions describe it.

## Going live (owner)

1. Approve storing the watchlist's tickers.
2. Outside market hours, apply the migration, after `20261227233000_private_splits.sql`.
3. Redeploy the private page and the collector.
4. Tick the box on the one device whose list should be in the email.
