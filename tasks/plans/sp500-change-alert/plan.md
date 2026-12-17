# Plan: alert when the S&P 500 list changes (item 24)

A list change needs a new pin, a new Hostless setting, and new names before its
effective session. Nothing tells the owner that S&P announced one.

1. `scripts/check_sp500_notice.py` (standard library only) reads the public S&P
   Global press release archive page with 100 releases (months of them, so a few
   missed daily runs lose nothing). It prints `link<TAB>title` for each release
   dated on or after December 5, 2026 (the December 4 notice is already pinned)
   whose title names the S&P 500 with join, add, leave, remove, delete, or replace. A
   failed fetch or a page with no releases exits 1. Titles are one line.
2. `.github/workflows/sp500-notice.yml` runs it daily and on demand, and opens
   one GitHub issue per link not already in an issue (open or closed). The issue
   lists the three steps. A single concurrency group without cancellation keeps
   two runs from filing twice. On PRs that change the script or workflow it only
   runs the check, to prove a runner can reach the page. Page text is only ever
   passed to `gh` as quoted arguments.
3. Tests with synthetic page text, no network. Update README, AGENTS, and tasks.

Rescoped: item 24 also asks for a drafted pin PR. That needs the private ticker
list, which stays out of CI and Git, so an agent drafts it when the owner asks
and the issue says so.

Timing: the alert is best effort, and the issue says so. A notice can name
several effective dates, some the same day. The issue tells the owner to read
every date in the notice, pin each one, and, for a session already collected on
the old list, note it in the deployment history (its snapshots stay as they are).

Known gaps: a change announced without "S&P 500" in its title (a rename or
spin-off) is not caught.

Accept: join and removal-only titles match; MidCap, SmallCap, and S&P 100 only
titles and releases before the start date do not; a rerun files nothing twice; a two-date, same-day style title matches and the
issue body carries the late-notice steps.
