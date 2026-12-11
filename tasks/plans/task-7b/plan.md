# Task 7b plan: effective-session S&P 500 membership (v2)

Branch: `claude/feat/sp500-effective-membership` · Task: `tasks/intraday-pilot-todo.md`, Task 7b · PR #80 (merged)

v2 revises v1 after Codex's adversarial review (5 blockers, 5 should-fix). Changes are marked [B1]..[B5], [S1]..[S5].

## Goal

Offline validator and recorder only: never accept a list that holds membership
before its effective session, never reuse a stale list quietly after it, and
record candidate snapshots before and after December 21. No provider calls,
hosted runs, downloads, or runner changes.

## Moved to the follow-up PR [B4, B5, S2]

The pre-market hook in `public_session.py`, `--recurring @sp500`, the log
checker's degraded result for stale membership, the source-date window for a
freshly checked but unchanged export, the 9:30 to 9:35 restart window, and
adding `refresh_sp500.py` to both `Dockerfile.collector` targets. That PR
waits for the feed, writer, and Hostless prerequisites and Ben's approval.

## Steps

1. **Notice file.** New `--changes` JSON object:
   `{"checked_on": "YYYY-MM-DD", "changes": [{"effective_session": "YYYY-MM-DD", "add": [...], "remove": [...]}]}`.
   `checked_on` is when the operator last read S&P DJI announcements. Validate
   ISO dates, duplicate keys, ticker pattern, normalization like membership,
   non-empty entries, and no ticker twice across all add/remove lists. An empty
   `changes` list is valid only as an explicit, dated statement.
2. **Session mode requires a fresh notice [B1].** New `--session YYYY-MM-DD`.
   With `--session`, `--changes` is required, and `checked_on` must be on or
   before the session and no more than 7 calendar days earlier. Otherwise the
   refresh fails as `invalid_changes`. Without `--session`, the command behaves
   exactly as today, so the existing tests and runbook calls keep passing [S4].
3. **Candidate rules.** For each change: effective after the session means the
   candidate must contain every removal and no addition (else
   `future_membership`). Effective on or before the session means every addition
   and no removal (else `stale_membership`). Weekend or holiday effective dates
   compare as dates, so they apply to the next session.
4. **Saved list eligibility [B2].** In session mode, the saved list is reused
   only after the same rules in step 3 pass for it, whatever command saved it.
   A saved list with an upcoming addition or missing upcoming removal is not
   eligible. A saved list whose `effective_session` is after the requested
   session is not eligible. Accepted lists save `effective_session` = session.
5. **Results and exit codes [B3].** `updated` and `unchanged` exit 0.
   `fallback` exits 0 only when the saved list is eligible and passes every
   effective change. `stale_fallback` exits 3 when the saved list is eligible
   but conflicts with an already-effective change, with `stale_for_session:
   true`. `unavailable` exits 1. Every non-success report carries one reason
   code. A caller can never read a stale list as a clean result.
6. **Path guard in the shared entry [S3].** `refresh()` itself rejects an
   output path that resolves to the candidate, provider file, or notice.
7. **Record mode.** `--record` requires `--session` and `--changes`, writes
   nothing, and prints the candidate's `source_date`, an `observed_at` UTC
   timestamp kept separate from it [S1], count, SHA-256, tickers added and
   removed versus the saved list, and each change as `reflected`, `pending`, or
   `partial`. Index tickers are public; no prices appear.
8. **Docs in every feature commit [S5].** Runbook section in
   `tasks/provider-experiments.md`, Task 7b progress in
   `tasks/intraday-pilot-todo.md`, `AGENTS.md`, and `README.md`. The claim
   commit followed the claim-task skill's "commit only that line" step, which
   conflicts with the every-commit doc rule; I'll note that in the PR and let
   Ben decide whether the skill or the rule should change.

## Edge cases to test

- Dec 18 session, candidate already has the Dec 21 additions: `future_membership`, saved bytes unchanged.
- Dec 21 session, candidate keeps a removal or lacks an addition: `stale_membership`.
- One of two additions present: rejected on either side of the date.
- Correct Dec 21 candidate: `updated`, same count, new checksum, `effective_session` 2026-12-21.
- Repeat Dec 21 refresh: `unchanged`.
- Unreadable candidate with an eligible saved list: `fallback`, exit 0.
- Legacy-saved list that already holds Dec 21 additions, refreshed for Dec 18 with a bad candidate: `unavailable`, exit 1.
- Saved Dec 18 list, Dec 21 session, bad candidate: `stale_fallback`, exit 3.
- Saved list effective after the requested session: not eligible.
- Notice missing, malformed, overlapping, checked after the session, or 8 days old: `invalid_changes`.
- Empty but fresh notice: candidate accepted on the existing checks.
- Weekend effective date applies to the next session.
- Output path equal to the notice path: rejected before reading.
- Output write failure keeps the old file.
- Record mode writes nothing and reports reflected, pending, and partial changes.
- All existing `test_refresh_sp500.py` tests pass unchanged.

## Acceptance criteria

- Every edge case above has an offline test with no network or provider calls.
- `ruff check`, `ruff format --check`, `pytest tests`, `pre-commit run --all-files`, and `cz check` pass locally; CI passes on the latest commit.
- No change to `public_session.py`, `check_collector_log.py`, or Dockerfiles.
- Docs separate what is verified offline from the Dec 18/21 records and hosted work.

## Commits and PR

1. `chore: claim ...` (done).
2. `feat: hold S&P 500 changes until their effective session` (steps 1 to 6, tests, all four docs).
3. `feat: record S&P 500 candidate snapshots` (step 7, tests, all four docs).

One PR (#80). The runner hook and rollout get their own PR later.
