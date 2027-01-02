# Idea 23: pairs that drifted apart

A private view, "Drifted pairs", listing pairs of stocks that usually move
together but have not over the last 10 sessions. Frontend only: it reads the
existing `private_daily_closes` view and split list. No database change, no
collector work.

## Rules

1. Daily moves come from `dailyMoves` in `alike.ts` (split days dropped, missing
   sessions never bridged, only days collected to the close, 88-day limit, each
   taken against the day's middle move).
2. "Recently" is the last 10 daily moves. They must be 10 consecutive NYSE
   sessions; otherwise the view says why and lists nothing. The dates are shown.
3. "Usually" is the moves before those 10. A pair needs 30 shared ones and a
   correlation of at least 0.6 (`correlation` from `alike.ts`).
4. A stock is considered only if it has all 10 recent moves, so a split in the
   window leaves it out, and its change is last close / start close - 1.
5. Drifted: the two changes differ by at least 5 points and at least twice the
   usual difference (standard deviation of the earlier daily differences times
   the square root of 10).
6. Order by how many times the usual difference, each stock appears once, top 10.
7. Only listed stocks. No or old split list: the reason, no table.
8. The words state what happened, and never that the pair will close again.

## Files

- `frontend/src/features/private/drift.ts` (rules), `DriftPanel.tsx` (view).
- `menu.ts` and `PrivateScreener.tsx`: view id `pairs`, in Market after `quiet`.
- `tests/unit/drift.test.ts`, one browser test in `tests/private.spec.ts`.
- `.agents/instructions/screener.instructions.md`, ideas checklist.

Not in "My page": it would need the split list threaded through it.

## Acceptance

- Unit tests cover each rule and its boundaries, including too little history,
  a hole in the recent window, a split, an unfinished session, no usual pair,
  no drift, and ordering.
- The browser test covers the table, reasons, a failed load and retry, axe and
  320px.
- Lint, type check, unit and browser tests pass.
