import assert from "node:assert/strict";
import test from "node:test";
import { findHighs } from "../../src/features/private/highs.ts";

const snapshot = { session_date: "2026-12-11", cutoff: "2026-12-11T16:00:00Z" };
const row = (symbol: string, price: number | null) =>
  ({ symbol, name: symbol, sector: "X", price, market_cap: null, pe_ratio: null });
const history = (lines: Record<string, { today: number[]; week: number[]; weekDays: number[] }>) =>
  ({ ...snapshot, bySymbol: new Map(Object.entries(lines)) });

test("lists only prices strictly past every earlier collected one", () => {
  const found = findHighs(
    [row("UP", 12), row("DAY", 11), row("LOW", 7), row("FLAT", 10), row("LAGS", 20), row("NEW", 30), row("NONE", null)],
    history({
      UP: { today: [10, 11, 12], week: [11.5, 12], weekDays: [2, 1] },
      DAY: { today: [10, 11], week: [15, 11], weekDays: [2, 1] },
      LOW: { today: [9, 7], week: [8, 7], weekDays: [2, 1] },
      FLAT: { today: [10, 10], week: [10, 10], weekDays: [2, 1] },
      LAGS: { today: [10, 11], week: [9, 11], weekDays: [2, 1] },
      NEW: { today: [29, 30], week: [30], weekDays: [1] },
    }),
    snapshot,
  );
  assert.ok("day" in found);
  const names = (list: { row: { symbol: string } }[]) => list.map((item) => item.row.symbol);
  assert.deepEqual(names(found.day.high), ["DAY", "UP", "NEW"]);
  assert.deepEqual(names(found.day.low), ["LOW"]);
  assert.deepEqual(names(found.multi.high), ["UP"]);
  assert.deepEqual(names(found.multi.low), ["LOW"]);
  assert.equal(found.sessions, 2);
});

test("lists nothing at the first sweep, even with earlier sessions stored", () => {
  const first = history({ A: { today: [12], week: [10, 12], weekDays: [2, 1] } });
  assert.ok("reason" in findHighs([row("A", 12)], first, snapshot));
});

test("gives a reason instead of empty lists", () => {
  const rows = [row("A", 10)];
  const one = history({ A: { today: [10], week: [10], weekDays: [1] } });
  for (const [lines, shown] of [
    [undefined, snapshot], [null, snapshot], [one, null], [one, snapshot],
    [one, { ...snapshot, cutoff: "2026-12-11T16:05:00Z" }],
    [{ ...one, session_date: "2026-12-10" }, snapshot],
  ] as const) {
    assert.ok("reason" in findHighs(rows, lines, shown));
  }
});
