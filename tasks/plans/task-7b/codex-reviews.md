# Task 7b: Codex plan reviews

Each review ran on Ben's PC through the Codex plugin for Claude Code (codex 1.0.6):
`node codex-companion.mjs adversarial-review --wait --scope working-tree "<prompt + plan>"`, read-only, against origin/main 847d9e2.
Plans: [plan.md](plan.md) holds the latest version.

## Round 1: plan v1 (finished 18:37 UTC)

Verdict: needs-attention. Blockers remain (5 BLOCKER, 5 SHOULD-FIX).

- BLOCKER: Optional notices let the effective-session guard disappear. Require a valid notice covering the known rebalance before publishing through the session-aware path.
- BLOCKER: Fallback can activate an early list saved by the old command. Check every saved list against upcoming and effective changes before reuse.
- BLOCKER: A stale fallback can produce an all-green session (log checker ignores the stale record). Carry membership health into reconciliation.
- BLOCKER: Recurring scheduling crosses the documented rollout gate. Ship validator and recorder first; scheduling in the follow-up PR.
- BLOCKER: The collector image lacks the refresh module (Dockerfile.collector). Include it when wiring the runner.
- SHOULD-FIX: The source-date window conflates a fresh check with a new export. Keep publication date, observation time and target session separate.
- SHOULD-FIX: The pre-market hook leaves a 9:30 to 9:35 restart gap and can overrun the first sweep.
- SHOULD-FIX: The in-process path can bypass the output collision guard. Move it into refresh() and include the notice.
- SHOULD-FIX: The compatibility promise conflicts with an existing fallback test.
- SHOULD-FIX: The first feature commit omits AGENTS.md and README.md.

How Claude responded: v2 moved the runner hook, log checker and Docker change to a later PR, made the notice mandatory and dated, checked saved lists before reuse, added exit code 3 for a stale list, moved the path guard, kept the dateless command unchanged, and put docs in every feature commit.

## Round 2: plan v2 (finished about 18:41 UTC)

Verdict: needs-attention. Blockers remain (4 BLOCKER, 2 SHOULD-FIX). Resolved: S3, S4, S5. Moved out of scope with Codex's agreement: B4, B5, S2 (and the log-checker part of B3).

- BLOCKER: A fresh notice can forget a known rebalance. A fresh empty notice on Dec 21 can replace the Dec 18 notice. Reject any notice that silently drops a known change still needed.
- BLOCKER: A future session argument can publish membership early (`--session 2026-12-21` run on Dec 18). Allow future sessions only in record mode; gate writes on the current exchange date.
- BLOCKER: The stale fallback branch can't satisfy its own eligibility rule as worded. Give saved-list states explicit precedence: invalid or future first, then exit 3 for a past-effective mismatch, exit 0 only for a current file.
- BLOCKER: Legacy and session commands can disagree about the same saved file. The dateless writer can erase the session marker. Reject dateless writes to session-managed outputs and test mixed modes.
- SHOULD-FIX: Replaying a local file looks like a second upstream observation. Call the timestamp `recorded_at` and pair each record with documented upstream check evidence.
- SHOULD-FIX: The claim commit changed only the checklist, while AGENTS.md wants both docs in every commit. Needs Ben's decision.
