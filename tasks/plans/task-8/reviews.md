# Task 8 plan reviews

## Round 1: Codex out of usage (limit until 5:57 PM ET), so Claude self-reviewed v1 once (Ben's rule)

Blockers (normal runs would hit them), all fixed in v2:
1. `publish_snapshot` is SECURITY DEFINER but Postgres grants EXECUTE to PUBLIC by default, so any role could publish fake prices. Fixed: revoke from PUBLIC/anon/authenticated, fixed search_path, private schema not exposed, tested.
2. `security_invoker` views need the caller to have schema usage and table SELECT, or the owner reads nothing; v1 didn't grant them. Fixed: explicit grants plus owner-only RLS on both tables, tested for anon and a second user.
3. After close, a mid-day snapshot from a crashed collector would be labeled "Closing snapshot", showing stale prices as the close. Fixed: closing label only when the cutoff is within 5 minutes of the close; otherwise a warning.
4. Publishing on `measure()`'s status would publish sweeps the runner later marks `timeout`. Fixed: publish after the final status.

Should-fix, applied: require TOTP MFA (aal2) since the sign-in form is public; stub Supabase auth functions in the CI Postgres test; reuse the probe's proven connection host; always show the session date.

Follow-ups (not blockers): browse logic exists in Python and TypeScript (shared case file mitigates); 7-day retention is for evidence and can shrink later.

## Round 2: Codex adversarial review of v2 (2026-12-11, Codex round 1 of 3)

Verdict: needs-attention. 3 BLOCKER, 3 SHOULD-FIX. All fixed in v3:
1. BLOCKER: the last sweep is 3:55 p.m., so "closing snapshot" overstated prices. Fixed: never say closing; "last intraday snapshot" with time.
2. BLOCKER: a missed trading day could look healthy because the page trusted the snapshot's own session. Fixed: shared NYSE calendar file read by the page and the collector, plus a per-day collector status row.
3. BLOCKER: the writer lacked USAGE on the schema, so every publish would fail. Fixed: grant it, and CI connects as the real writer.
4. SHOULD-FIX: no TOTP flow, so aal1 would look like an empty store. Fixed: enrollment and challenge screens, prices load only at aal2.
5. SHOULD-FIX: real writes came before hosted access checks. Fixed: synthetic hosted check of four session types first.
6. SHOULD-FIX: concurrent or retried publishes. Fixed: advisory lock in one transaction, idempotent replay, concurrency tests.
Also added Codex's next step: confirm the Hostless Free plan and image fit before enabling the writer.

## Round 3: Codex adversarial review of v3 (2026-12-11, Codex round 2 of 3)

Verdict: needs-attention. Confirmed fixed: closing label, writer schema grant, TOTP flow, synthetic access gate. Ben approved the plan during this round, so these go straight into the build (PR 84 / PR B):
1. BLOCKER: an IJR (@pilot) worker could publish its list as S&P 500 data. Fix in PR A: publishing is wired only for `@sp500`, after the existing pin check for that session; a test proves a passing @pilot sweep cannot publish. Rollout step 4 also confirms the deployed command is `@sp500`.
2. BLOCKER: prior-session prices are unmarked between the open and the first publish. Fix in PR B: from the open, anything not from today is labeled "previous session"; the grace period only delays the "collection failed" warning. Test at 9:30 ET.
3. BLOCKER: the concurrency test assumed one lock order. Fix in PR A: test both orders, assert the latest cutoff never moves backward, and the identical-cutoff check runs before the ordering guard so a retry after a newer commit still returns `duplicate`.
4. SHOULD-FIX: function owner needs table grants and RLS policies. Done in the PR A migration and tested with the real roles.
5. SHOULD-FIX: no read path for start status. Done: owner-only `public.private_collector_days` view, in the access matrix.
6. SHOULD-FIX: collector image needs the new files and CA. Done in PR A's Dockerfile.collector, with an offline image check.
One Codex plan round is left; the code still gets its own review.

## PR B plan: adversarial review (2026-12-11, Claude reviewer agent, fresh context)

Verdict: approve with fixes, no blockers. All applied in the build:
1. Last publish can land ~16:00:15, so wait close + 2 min before "stopped early".
2. Grace and stale thresholds 12 min (slow sweep + publish wait + 60 s reload), tested at 9:41/9:42 and 12/13 min.
3. Labels re-run on a 30 s clock even when reloads fail; Playwright outage test.
4. DST-safe Eastern times via Intl per date; unit tests on Mar 9 and Nov 2, run in Asia/Tokyo.
5. Unverified TOTP factors come from listFactors().all, removed before a new setup.
6. private-site/vercel.json: framework null, install/build with `cd ..`, output dist.
NITs applied: CSP violations asserted in Playwright, one message for owner-before-data vs non-owner, runbook adds sign-ups off / TOTP on.

## PR B code: stock-vision-security-reviewer (2026-12-11)

No blockers. Applied: runbook says to finish TOTP setup right after the first deploy (password alone can start setup until a factor is verified); sessions in sessionStorage; test Supabase URL accepted only for the e2e build; env check also in `vite dev --mode private`; no-store on /index.html. Unverified: Supabase requiring aal2 to add a second factor, hosted settings.
