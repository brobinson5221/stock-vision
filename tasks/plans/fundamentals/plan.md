# Private fundamentals (P/E and market cap)

Approved by the owner on 2026-12-14. Cost: $0. The private page has no P/E or
market cap because nothing collects them.

## Decisions

- Source: Finnhub free plan, `GET /stock/metric?metric=all` with the key in the
  `X-Finnhub-Token` header. Personal, non-professional use only, no
  redistribution, delete the data if the account ends
  ([terms](https://finnhub.io/terms-of-service)). Fallback if coverage is poor:
  SEC EDGAR, a separate plan.
- Runs once a day after the close on the owner's PC. The Hostless collector does
  not change.
- Step 1 shows P/E and market cap. EPS, dividend yield and the 52-week range are
  stored now and shown in a later task.

## Steps

1. Migration `20261215000000_private_fundamentals.sql`:
   - `private_prices.fundamentals` (symbol primary key; nullable `market_cap`
     in USD, `pe_ratio`, `eps`, `dividend_yield`, `week52_high`, `week52_low`;
     `fetched_at`), RLS on, owner-only select like `reference`.
   - View `public.private_fundamentals` (`security_invoker`), select for
     `authenticated` only.
   - `private_prices.publish_fundamentals(jsonb)`: validates the payload and
     upserts the answered symbols and drops those no longer in the snapshot.
   - `private_prices.snapshot_symbols()`: tickers of the newest snapshot.
   - Both functions are `security definer`, owned by
     `stock_vision_publish_owner`, executable only by `stock_vision_writer`.
     Error text never names a ticker.
2. `scripts/publish_fundamentals.py`: read the Finnhub key and writer DSN from
   the environment or Windows Credential Manager, ask the database for the
   symbols, fetch at most one a second, map the fields, publish once. Output is
   counts only.
3. Private page: load the view, fill `market_cap` and `pe_ratio`, show the
   source and the fetch date. Add the view name and source text to
   `check:public-bundle`, and made-up rows to replay.
4. Runbook, `README.md`, `AGENTS.md`: setup, the daily Windows scheduled task,
   removal. Apply the migration in Supabase and record it (owner approval).

## Edge cases

- A symbol Finnhub does not know, or a company with losses (no P/E), stores
  nulls and shows "Unavailable".
- HTTP 429: wait 60 seconds and retry. 401 or 403: stop at once, publish nothing.
- Publish nothing, exit nonzero and keep yesterday's table when fewer than 90%
  of symbols answered, fewer than 50% have a market cap, or fewer than 50% have a
  P/E. Each floor applies on its own.
- Finnhub reports market cap in millions; store USD.
- Non-finite numbers, and a market cap or price range at or below zero, become
  null. A negative EPS or P/E is kept.
- No snapshot yet: nothing to fetch, exit nonzero.
- The view is missing or fails (migration not applied): prices still show, with
  a note that fundamentals are unavailable.
- The PC is off: old values stay; the page shows the fetch date and warns when
  it is more than four days old.

## Acceptance

- [ ] SQL test: the writer can publish and list symbols, cannot read tables;
  anonymous and non-owner users read nothing; bad payloads are rejected.
- [ ] Script tests with a fake Finnhub: mapping, thresholds, 429, 401, no
  secret or ticker in output.
- [ ] Page tests: values shown, date shown, failed view keeps prices.
- [ ] `check:public-bundle`, Ruff, ty, pytest and frontend checks pass.
- [ ] Owner: Finnhub key saved; first real run shows P/E on the private page.

## Commits and PR

One PR from `claude/feat/private-fundamentals`: claim and plan; migration with
SQL tests; script with tests; page with tests; docs. The owner merges. Apply the
migration before the merge deploys the page.
