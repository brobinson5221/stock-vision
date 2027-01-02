# Quiet before a move (idea 27)

Branch `claude/feat/quiet-before-move`, combined into one PR with its group.

1. View `private_daily_ranges`: each stored session's lowest and highest half-hour price per symbol.
   The daily closes store has no highs or lows.
2. `quiet.ts`: the middle day's range over the last 5 full days against the 10 before; listed at 75%
   or less. Early closes, the running day and days that stopped early are not counted. A stock needs
   11 of the half-hour prices on all 15 days. A split between days does not change a percent range.
3. `QuietPanel.tsx`: the 20 that shrank the most, the typical stock's change, and no forecast.

- [x] Code, unit, browser and database tests, made-up replay data.
- [x] Apply `20261229000000_private_daily_ranges.sql` (owner's approval), January 1, 2027.

Review: Codex, two rounds, four fixed (a day counted before its close, an older price not marked, a test
clock, newest missed days not said). The saved screen pictures still need refreshing from CI.
