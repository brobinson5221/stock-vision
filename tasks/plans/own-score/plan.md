# Own score ranking

The owner asked for this on December 24: he chooses how much price move, P/E and
company size matter, and the private page ranks every stock by that score.

1. `features/private/score.ts`: pure ranking. Each factor in use gives 0 to 100
   points by the stock's place among the ranked stocks (equal values share), and
   the score is the weighted average. Weights are Off, A little, Some, A lot.
   Each factor also picks which end scores higher.
2. `features/private/ScorePanel.tsx`: the "My score" view. Choices are saved in
   the browser with `useStored`. Each row shows every part's value and points.
3. A stock missing a factor in use (including a zero or negative P/E) is listed
   under "Not ranked" with the reason, never scored as best or worst. Price move
   follows the sector strip's rules: since the previous session's close, current
   bars only.

No database or collector change. Screenshots in the PR use made-up data.

Acceptance: unit and Playwright tests, lint and the private build pass.

Codex was out of usage (until December 27), so Claude reviewed this once.
