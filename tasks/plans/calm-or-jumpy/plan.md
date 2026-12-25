# Calm or jumpy list

Asked for on December 24. Branch `claude/feat/calm-or-jumpy`, one PR.

1. `calm.ts`: average each counted session's (high − low) / low from `private_price_history`.
   A session counts with at least seven half-hour prices; a running session does not count; a stock
   missing a counted session is left out.
2. `CalmPanel.tsx`: the ten jumpiest and ten calmest, as a view beside "Gaps".
3. Unit and browser tests, then screenshots from replay (made-up data).

No database, collector, or hosted change. Review: Claude, one round (Codex out of usage), no blockers.
