# Task 8 plan: private real-price screener (v3, 2026-12-11)

v3 applies Codex round 1. Review history: [reviews.md](reviews.md).

Scope: `tasks/intraday-pilot-todo.md` Task 8. Publish validated S&P 500 sweeps
privately and show them in the screener. The public Hostless demo and Vercel
previews stay on `synthetic-sample`. Status: approved by Ben on 2026-12-10 at
8:30 PM ET. Built and merged: PR A #84 (Dec 10), PR B #88 (Dec 11), and the
security follow-ups PR #89 (Dec 11). Supabase setup steps 1 to 4 done Dec 10.
Hosted setup finished Dec 11 (PR #89 migration, publish setting, private
Vercel project; see the deployment history). Still open: the real-price
Chromium check on the first published snapshot. The PUBLIC-executable function
audit is done and its advisory-lock gap was accepted by the owner.

## What exists today (checked on origin/main 1b61133)

- Collector: `scripts/public_session.py` runs `public_bars.py` per sweep. The
  subprocess prints `{"cutoff", "bars": {symbol: {"bar_start", "close"} | null}}`;
  `measure()` turns it into aggregates and the session logs only aggregates.
  Nothing is stored. Worker `sv-smoke` runs `--recurring --stay-alive @sp500`.
- API: `stocks/router.py` serves `load_sample_stocks()` through
  `Depends`. `stocks/snapshots.py` (`IntradaySnapshots`) is an in-memory,
  single-process publisher used only by tests. `Stock.price` must be > 0, so a
  missing price cannot be represented yet.
- Frontend: `features/screener/api.ts` validates the page and shows source,
  `as_of` and a stale flag. Filtering, sorting and paging run in
  `stocks/service.py`.
- Storage evidence (PR 74, merged): free Supabase project
  `stock-vision-storage-test` (US East, ACTIVE_HEALTHY today) held a synthetic
  list in a private schema with RLS on, no grants for `anon` or `authenticated`,
  a restricted reader role over verified TLS, and the same checksum across four
  Hostless worker restarts. Not yet proven: a recurring writer, steady free-plan
  usage, browser sign-in, and pausing over holidays.
- Hosting: Hostless plans went live today. Free pool is 0.3 vCPU, 512 MiB RAM,
  512 MiB storage; the demo plus worker already fill it (0.3 vCPU, 512 MiB
  observed Dec 9). Static site hosting is free and outside the pool.

## Decision: Supabase holds the data and the login, the browser reads it

Recommended layout ($0, no new server):

1. Collector worker (existing) writes one snapshot row per passing sweep to
   Supabase through a write-only Postgres role.
2. Supabase Auth signs Ben in. Row-level security lets only his user id read.
3. A private build of the existing frontend reads the latest snapshot straight
   from Supabase and filters, sorts and pages the ~503 rows in the browser.
4. The private build is a second Vercel Hobby project from the same repo
   (`stock-vision-private`). The public project and Hostless demo are unchanged.

Rejected for now: a private FastAPI service (needs Hostless compute beyond the
Free pool, so about $5/month on Lite); serving the private API from the worker
(mixes the collector with a public HTTP surface); a Postgres RPC that
re-implements `service.py` in SQL (more code to keep in step).

Tradeoff to accept: browsing logic exists twice (Python for the public API,
TypeScript for the private page). Mitigation in step 6: one shared JSON case
file that pytest and the frontend tests both run.

## Numbered plan

### 1. Storage schema and roles (Supabase, SQL migration in Git)

- Reuse the existing free project, renamed in the dashboard to
  `stock-vision-private`; drop the probe schema and probe roles after the new
  schema passes its checks.
- Schema `private_prices` (not exposed through the Data API except the one
  view below):
  - `snapshot(id bigint identity, session_date date, cutoff timestamptz unique,
    session_close timestamptz, universe_sha256 text, symbol_count int,
    fresh int, missing int, published_at timestamptz default now(),
    rows jsonb)`; `rows` holds `[{symbol, close|null, bar_end|null}]`.
    `CHECK`s: cutoff on a whole minute, `jsonb_array_length(rows) = symbol_count`,
    `fresh + missing <= symbol_count`.
  - `reference(symbol text primary key, name text, sector text, as_of date)`:
    names and sectors from the dated private list, loaded by Ben in the SQL
    editor. Ticker lists stay out of Git.
- `publish_snapshot(payload jsonb)`: `SECURITY DEFINER`, the only thing the
  writer role may execute. It validates the payload (cutoff newer than the
  latest row, every close positive and finite or null, bar_end <= cutoff and
  on the session date, symbol count and checksum equal to the payload header),
  inserts, and deletes rows older than 7 calendar days, all in one
  transaction that first takes `pg_advisory_xact_lock` on a fixed key, so two
  writers cannot both pass the newest-cutoff check. Replaying the same cutoff
  with an identical payload returns `duplicate` and counts as success (safe to
  retry after a lost acknowledgment); the same cutoff with a different payload
  raises. A failed check raises and inserts nothing. It sets a fixed `search_path`,
  is owned by a non-login role, and `EXECUTE` is revoked from `PUBLIC`,
  `anon` and `authenticated` (Postgres grants it to everyone by default).
  The function lives in `private_prices`, which is not exposed through the
  Data API, so it cannot be called over REST.
- Roles: `stock_vision_writer` (login, `USAGE` on `private_prices` and
  `EXECUTE` on that function only, no table grants; CI connects as this real
  role, publishes a synthetic snapshot, and checks direct table reads and
  writes are denied); Supabase `authenticated` gets SELECT on a view
  `public.latest_private_snapshot` (latest row by cutoff) and
  `public.private_reference`, both `security_invoker` views. Because the views
  run as the caller, `authenticated` also gets `USAGE` on `private_prices` and
  `SELECT` on the two tables, and RLS on both tables allows only
  `auth.uid() = '<Ben's user id>'` with MFA (`auth.jwt()->>'aal' = 'aal2'`).
  `anon` gets no schema usage, no grants and no policy. A test asserts every
  path (view, table, function) for `anon`, Ben at `aal1`, a second user at
  `aal2`, and Ben at `aal2` (the only one that reads).
- `private_prices.collector_day(session_date primary key, status, updated_at)`:
  the writer function also records each trading day's start outcome
  (`collecting`, `start_window_missed`, `universe_invalid`) so the page can say
  why today has no data. Same writer grants (through a second function).

### 2. Collector publishing (worker, after a sweep passes)

- `sweep()` keeps the parsed bars in memory. After the runner has applied
  its final status (including the timeout override in `run_session` and
  `run_pilot`), call `publish(bars, report, session)` once if that final
  status is `passed`.
- Use the same Supabase host type the December 10 probe proved from Hostless
  (record it in the runbook); do not switch between direct and pooler hosts
  without a new probe.
- Publish only `passed` sweeps. A low-coverage, timeout, throttled or invalid
  sweep publishes nothing, so the last good row stays.
- The writer connects with `psycopg` (added to the locked `collector` group)
  using `sslmode=verify-full` and the pinned Supabase root certificate already
  used by `Dockerfile.storage-probe`. Connection string comes from a private
  Hostless setting `STOCK_VISION_PUBLISH_DSN`. If it is unset, publishing is
  off and the collector behaves exactly as today.
- A publish failure (database paused, network, check violation) never fails the
  sweep. Retry once on a connection error (safe because replay is idempotent),
  all within a 10 s budget so it cannot push the next sweep past its slot.
  Then log one aggregate record `{"publish": "failed", "cutoff", "reason"}`
  (a `publish` key, not `status`, so the existing log checker does not count it
  as a sweep), with a short reason class, never the DSN or row data.
- `check_collector_log.py` counts `published` and `publish_failed` separately
  from the sweep verdict, so publishing problems show up without changing the
  existing 95% rule.

### 3. Sign-in (simplest for one owner)

- Supabase Auth, email and password, plus TOTP (free). Ben creates his user in
  the Supabase dashboard; public sign-ups are turned off. The RLS policy
  requires `aal2`, since anyone can reach the sign-in form.
- The page follows Supabase's MFA flow: password sign-in gives `aal1`; the
  page then checks `getAuthenticatorAssuranceLevel()`. With no factor it shows
  a one-time enrollment screen (QR code, then verify a code); with a factor it
  shows a code prompt (challenge and verify). Prices load only once the session
  is `aal2` and the user id is Ben's, so an `aal1` session never shows an
  empty table. A sign-out button clears the session and the cached prices. Sessions persist in the browser via
  `@supabase/supabase-js` defaults.
- The RLS policy names Ben's user id, so even a second account created by
  mistake reads nothing.

### 4. Private page and data source

- Build flag `VITE_STOCK_SOURCE=private` plus `VITE_SUPABASE_URL` and
  `VITE_SUPABASE_PUBLISHABLE_KEY` (public by design; protection comes from RLS).
  Without the flag the build is today's public screener and contains no
  Supabase code (dynamic import, checked in the build test).
- Split `fetchStocks` behind a small source interface: the public source keeps
  calling `/api/stocks`; the private source loads the latest snapshot and the
  reference once per refresh, merges them, validates them like `isStock`, then
  filters, sorts and pages locally. Reload the snapshot every 60 s while the
  tab is visible, and keep the existing abort and stale-result guards.
- Rows: name and sector from `reference`; a symbol without a reference row
  shows its ticker as name and "Unclassified" as sector. Market cap and P/E
  are null ("Unavailable") for now.

### 5. Time, stale and partial states (shown in Chromium)

- Header: "Data source: Public.com 1-minute bars (private). As of <cutoff,
  Eastern time>." plus "Published <published_at>".
- The page never calls a snapshot "closing": the last regular sweep's cutoff
  is 3:55 p.m. (12:55 p.m. on early closes), not the close. Labels say "Last
  intraday snapshot, <weekday, date> `<time>` ET".
- The page works out the expected session itself, from a shared
  `nyse_calendar.json` (holidays and early closes) that `public_session.py`
  also loads, with a test that both read the same file. It does not trust the
  stored snapshot's own dates.
- During a session, after a 10-minute grace from the open: a warning when the
  latest snapshot is not from today, or now - cutoff > 10 minutes. The text
  uses today's `collector_day` status when present ("Collection didn't start
  today (worker restarted late)") and keeps the old timestamp visible.
- Outside a session: no warning only if the latest snapshot is from the most
  recent completed session and its cutoff is that session's final slot.
  Otherwise "Collection stopped early at `<time>` on `<date>`" or "Latest data is
  from `<date>`, not `<expected date>`". A year missing from the calendar shows
  "Market calendar unavailable" and treats data as stale.
- Per row: price shows its own bar end time in a tooltip and accessible text.
  A bar older than 5 minutes before the cutoff is marked "older bar"; a null
  close shows "No price" and sorts last; price filters exclude it.
- No row at all yet: "No private snapshot has been published yet."
  Signed out or RLS denial: sign-in form, never a blank table. Supabase paused
  or unreachable: "Private data is unavailable right now" with the last error
  time, no fallback to synthetic data on the private page.
- Schema: add an optional private row type with nullable `price` and
  `bar_end`; the public `Stock` model and API stay unchanged.

### 6. Tests (all offline, no provider calls in CI)

- Python: publish payload builder (missing bars, older bars, count and
  checksum), publish called only on `passed`, failure logs `publish_failed`
  and the sweep result is unchanged, DSN unset means no publish, log checker
  counts.
- SQL: a migration test against a throwaway local Postgres in CI (service
  container, with a small stub of Supabase's `auth.uid()`/`auth.jwt()` and the
  `anon`/`authenticated` roles, kept in the test folder) covering the function's checks, rejection of an older cutoff, `EXECUTE` denied to `PUBLIC`,
  7-day pruning, writer cannot SELECT or INSERT directly, `anon` reads nothing,
  a non-owner `authenticated` id reads nothing.
- Frontend: shared browse cases (JSON) run against `service.py` in pytest and
  against the TS browser in Vitest; Playwright on a mocked private source for
  signed out, `aal1` code prompt, live, stale, missed day, collection stopped
  early, weekend, holiday, early close, partial rows and unavailable store;
  public build contains no Supabase URL.
- SQL concurrency: two connections publishing different cutoffs at once
  (older one must fail), a crash before commit leaves nothing, a replay after
  commit returns `duplicate`.
- Hosted access check with synthetic data, before any real write (rollout
  step 3): a script run from Ben's PC checks both views for anonymous, Ben
  `aal1`, a temporary second user at `aal2` (deleted afterwards) and Ben
  `aal2`, and that the public Hostless and Vercel pages still report
  `synthetic-sample`.

### 7. Security rules

- No secrets in Git, CI or the browser bundle. The browser holds only the
  publishable key. The writer DSN lives only in the Hostless private setting.
  The Supabase service-role key is never copied anywhere.
- Writer role can only call `publish_snapshot`; the owner can only read.
- Raw provider payloads are not stored; only close and bar time per symbol.
- Logs stay aggregate. Public Individual API terms: data stays for Ben's
  personal use behind his login; no sharing the private URL's data.

### 8. Cost ($0) and what could change it

- Supabase Free: 500 MB database, 50,000 monthly users, 2 active projects.
  Estimate: ~35 KB per snapshot x 78 sweeps x 5 trading days kept ~ 14 MB.
- Vercel Hobby: free for personal, non-commercial use.
- Hostless: no new compute; the writer runs inside the existing worker.
- Risks: Supabase pauses a free project after 7 idle days (weekday writes
  should keep it awake; verify over a holiday); Hostless Free pool is full, so
  any extra Hostless service means Lite at $5/month; Ben's Hostless account
  must actually be on the Free plan after today's launch; Vercel Hobby limits
  commercial use. Any of these: stop and ask before paying.

### 9. Rollout

1. PR A (code, offline): migration SQL + tests, collector publish step behind
   the unset DSN, log checker counts. Merge does nothing live.
2. Ben applies the migration in Supabase (Claude can do it via the Supabase
   connector with his OK), creates his user, turns off sign-ups, loads the
   reference list, creates the writer password.
3. Publish one synthetic snapshot as the writer, run the hosted access check
   from section 6, then delete the synthetic rows. Stop here if any case
   fails.
4. Ben confirms the Hostless account is on the Free plan and the updated
   collector image still fits its current allocation, then adds
   `STOCK_VISION_PUBLISH_DSN` (this redeploys the worker). Next session:
   confirm `published` records and rows in Supabase.
5. PR B (frontend): private source, sign-in with TOTP, states, tests. Ben
   creates the `stock-vision-private` Vercel project with the three env vars.
6. Rerun the hosted access check against the real data; record evidence in
   the runbook and tick Task 8.

Rollback: remove `STOCK_VISION_PUBLISH_DSN` (collector back to today's
behavior); pause or delete the private Vercel project; revoke the writer role
login. The public demo is never touched, so it needs no rollback.

### 10. What Ben must do himself

- Approve this plan (and any spending, which this plan avoids).
- In Supabase: rename or keep the project, create his user, disable sign-ups,
  set the writer password, load the reference list (or OK Claude doing the
  SQL parts through the connector).
- In Hostless: confirm the account is on the Free plan; add the DSN setting.
- In Vercel: create the private project and paste three env values.
- Merge PR A and PR B.

## Commit checkpoints and PR boundaries

- PR A, `claude/feat/publish-private-snapshots`: commit 1 claim line; commit 2
  migration + SQL tests + CI service container; commit 3 collector publish step +
  Python tests + log checker; README and AGENTS.md updated in each feature
  commit. Reviewers: data-engineering, collector, architecture.
- PR B, `claude/feat/private-screener-page`: commit 1 claim; commit 2 source
  interface + shared browse cases; commit 3 private page, sign-in and states +
  Playwright. Reviewers: architecture, accessibility, test-gap.
- Docs PR for hosted evidence after rollout.

## Acceptance criteria

- [ ] Anonymous and non-owner requests return no private rows; public Hostless
      and Vercel still serve only `synthetic-sample`.
- [ ] Only passing sweeps publish; a failed sweep or worker restart keeps the
      last good snapshot readable with its original cutoff.
- [ ] Each price keeps its own bar time; missing prices are shown, not zero.
- [ ] Live, stale, closed, partial and unavailable states verified in Chromium.
- [ ] Screener reads make zero Public calls.
- [ ] pytest, Ruff, frontend lint/build, Playwright and SQL tests pass in CI.
- [ ] USD 0.00 on Supabase, Vercel and Hostless after one full session.
- [ ] A sample of published closes compared with an independent feed; gaps
      recorded (existing Task 8 item).
