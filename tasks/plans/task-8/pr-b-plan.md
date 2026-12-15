# Task 8 PR B plan: private screener page (v1, 2026-12-11)

Builds rollout step 5 of the approved [Task 8 plan v3](plan.md) plus the PR B
items from Codex plan round 2 ([reviews.md](reviews.md)) and the PR 84
security review. Branch `claude/feat/private-screener-page`, PR #88 (merged 2026-12-11; branch deleted).

## Reads (already live in Supabase)

- `public.latest_private_snapshot` (one row: session_date, session_open,
  session_close, cutoff, symbol_count, fresh, missing, published_at,
  rows `[{symbol, close|null, bar_end|null}]`)
- `public.private_reference` (symbol, name, sector, as_of)
- `public.private_collector_days` (last 10: session_date, status, updated_at)

All three are `security_invoker` views; RLS returns rows only to Ben's user at
`aal2`. Anyone else gets zero rows, never an error.

## Build and deploy

1. `npm run build` stays the public screener. `npm run build:private` is
   `vite build --mode private`. `App.tsx` picks the private app only when
   `import.meta.env.MODE === "private"`, through a dynamic import, so the
   public bundle has no Supabase code. A Node check greps the public `dist`
   for `supabase` and fails if found.
2. `vite.config.ts` in private mode requires `VITE_SUPABASE_URL`
   (`https://<ref>.supabase.co`) and `VITE_SUPABASE_PUBLISHABLE_KEY`
   (must start `sb_publishable_`; a `sb_secret_` key or a legacy JWT whose
   role is not `anon` fails the build). It writes a CSP `<meta>` whose
   `connect-src` is that exact URL.
3. `frontend/private-site/vercel.json` is the second Vercel project's root
   (Root Directory `frontend/private-site`): install and build run in
   `frontend/` with `..`, output lands in `private-site/dist`. It has no
   `/api` rewrite, so the private site cannot relay anything through Hostless
   or Vercel functions. Headers: strict CSP (`default-src 'none'`, scripts and
   styles `'self'`, `img-src 'self' data:` for the QR code, `connect-src
   https://*.supabase.co`, `frame-ancestors 'none'`, `base-uri 'none'`,
   `form-action 'none'`), `X-Frame-Options: DENY`, `Referrer-Policy:
   no-referrer`, `Cache-Control: no-store` on the HTML. The meta CSP narrows
   `connect-src` to the one project URL.
4. The public `frontend/vercel.json` is unchanged.

## Sign-in flow (supabase-js v2, the one new runtime dependency)

- Signed out: email + password form (`signInWithPassword`).
- `aal1` with a verified TOTP factor: code prompt (`challengeAndVerify`).
- `aal1` with no verified factor: remove leftover unverified TOTP factors,
  `enroll`, show the QR image and the setup key, then verify a code. The
  enrolment secret lives only in component state, is cleared on success,
  cancel or sign-out, and is never logged or stored.
- `aal2`: load data. No query runs before `aal2` (the data hook is mounted
  only then). Sign out clears the session and the cached prices.
- RLS names Ben's id, so a second account at `aal2` sees "No private data is
  visible to this account". The page does not hard-code his user id (it stays
  out of Git); RLS is the boundary.

## Data and browsing

- Load the three views together, validate every field (symbol pattern,
  finite close > 0 or null with null bar_end, bar_end within the session and
  at or before the cutoff, row count = symbol_count), then merge with the
  reference (missing reference: ticker as name, "Unclassified" sector).
- Reload every 60 s while the tab is visible and on "Reload stocks". A failed
  reload keeps the last good data and shows "Private data is unavailable right
  now (last error `<time>` ET)". No fallback to synthetic data.
- `Screener` takes a `fetchPage` prop (default: today's `/api/stocks`
  fetch). The private page passes a local browser that mirrors
  `stocks/service.py`: same filters, ranges (422 rules become
  `StockRangeError`), sort with nulls last in both directions, stable symbol
  tie-break, paging, and sector options. Abort and stale-result guards stay.
- Shared case file `tests/fixtures/browse_cases.json`: pytest runs it against
  `browse_stocks`, `node --test` runs it against the TypeScript browser (Node
  type stripping, no Vitest dependency).

## Time and state labels (America/New_York)

- Calendar: `frontend/src/features/private/nyse_calendar.json`. A pytest
  check asserts it equals `NYSE_HOLIDAYS` and `NYSE_EARLY_CLOSES` in
  `scripts/public_session.py`. (Plan v3 said the collector would load the same
  file; that would change and redeploy the collector, which another thread
  owns, so the equality test gives the same guarantee.)
- Final slot = close - 5 min (3:55 PM, 12:55 PM early close).
- In session (open <= now < close):
  - snapshot not from today: "Previous session prices" from the open; after
    a 10-minute grace also a warning using today's collector status
    (`start_window_missed`, `universe_invalid`, `collecting`, none).
  - now - cutoff > 10 min: "Latest snapshot is N minutes old".
- Outside a session: expected = most recent completed session.
  Final slot on that date: "Last intraday snapshot, <day, date> `<time>` ET".
  Earlier cutoff that day: "Collection stopped early at `<time>` on `<date>`".
  Older date: "Latest data is from `<date>`, not `<expected date>`".
  Year missing from the calendar: "Market calendar unavailable", stale.
- No snapshot: "No private snapshot has been published yet."
- Per row: price with its bar end time (visible text in a tooltip plus
  screen-reader text); older than cutoff - 5 min: "older bar"; null close:
  "No price", sorts last, excluded by price filters.

## Tests

- Node unit (`npm run test:unit`): browse cases, calendar and state labels
  at fixed clocks (9:30 open with yesterday's data, 9:41 missed start, live,
  stale mid-session, after close complete, stopped early, weekend, holiday,
  early close, calendar year missing), payload validation, key checks.
- Playwright with a second preview server on the private build, Supabase
  mocked by `page.route` on a fake `https://test-ref.supabase.co`: signed
  out, wrong password, code prompt, enrolment (QR shown, secret cleared),
  live table with bar times, partial rows, stale banner, unavailable store,
  sign-out clears data, and no request ever goes to `/api/`.
- Public build check: no `supabase` string in `frontend/dist`.
- pytest: shared browse cases, calendar equality.
- CI: add `test:unit` and the private Playwright project to the frontend job.

## Commits

1. claim (done)
2. `feat:` source interface, local browser, shared cases (pytest + node)
3. `feat:` private app: build mode, sign-in and MFA, data, labels, deploy
   config, Playwright, docs (README, AGENTS.md, runbook, checklist)

## What Ben does after merge

Create Vercel project `stock-vision-private` from this repo, Root Directory
`frontend/private-site`, env vars `VITE_SUPABASE_URL` and
`VITE_SUPABASE_PUBLISHABLE_KEY`; in Supabase Auth add the Vercel URL to the
allowed redirect/site URLs; sign in once, enrol TOTP. Then the hosted access
check (rollout step 6).
