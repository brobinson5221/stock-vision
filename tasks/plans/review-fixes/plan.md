# Review follow-ups from PRs 154, 143, and 151

Approved by the owner on December 21: the small fixes left from old reviews. One
PR, `claude/fix/review-follow-ups`, in one commit because the steps share the same docs. No hosted
writes and no setting changes.

## Steps

1. Reference load (PR 154), `scripts/load_reference.py`:
   - The upsert gets `where reference.as_of <= excluded.as_of`, so rerunning an
     older file leaves newer rows alone and rerunning the same file still works.
   - A Gitleaks rule blocks committed reference SQL: the generated insert header
     followed by a literal row. Synthetic case in `test_gitleaks_rules.py`.
   - The runbook says how to copy the SQL as UTF-8 in Windows PowerShell 5.1.
   - Tests: a non-ASCII name and a space-separated class ticker in the unit test,
     and the generated SQL, run twice and then older, on the disposable Postgres.
2. Uncounted bad prices (PR 143):
   - `public_bars.completed_bar` counts a nonnumeric close inside the day's
     completed window as `bad_close`.
   - `public_session.sweep` returns `_bad_close` for any valid response, and
     `run_session` counts it even when the sweep misses the coverage threshold or
     overruns. The record is emitted if any sweep passed or any bad close was seen.
   - After the close, one extra fetch checks the last five minutes. It runs only
     when a sweep passed and throttling is not sustained. It is never published,
     pinged, or counted as a scheduled sweep. The record gains `close_checked`,
     true only when that fetch passed with its cutoff at the close and 95% of
     tickers had the final minute's bar.
   - With no passing sweep the record's `never_priced` is `null`, not zero.
3. Watchlist groups and pages (PR 151):
   - A typed group called `All groups` or `No group` (any case) shows as
     `<name> (your group)` in the list, and the suffix repeats until no other
     group has that label.
   - Replay mode re-sends `replay:` storage events under the real key, in
     `replay/main.tsx` only. This also closes the PR 134 follow-up.
   - An empty later page with results remaining loads the last page that has
     rows. This also closes the PR 156 follow-up.

## Left open

- Two tabs saving a group name at the same instant (PR 151): one person cannot
  type in two tabs at once, and a lock would make every saved setting
  asynchronous.

## Acceptance

Ruff, `ty`, zizmor, pytest, pre-commit, frontend lint, unit, build,
public-bundle check, and browser tests pass. Each fix has a test that fails
without it, except the runbook line.
