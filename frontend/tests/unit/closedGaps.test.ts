import assert from "node:assert/strict";
import test from "node:test";
import { findClosedGaps } from "../../src/features/private/closedGaps.ts";
import { readBaselines } from "../../src/features/private/changes.ts";

const snapshot = {
  session_date: "2026-12-11", session_open: "2026-12-11T14:30:00Z", session_close: "2026-12-11T21:00:00Z",
  cutoff: "2026-12-11T16:00:00Z", published_at: "2026-12-11T16:00:40Z",
  symbol_count: 4, fresh: 4, missing: 0, rows: [],
};
const stored = (screen: string, cutoff: string, prices: Record<string, number>) => ({
  screen, session_date: cutoff.slice(0, 10), cutoff,
  rows: Object.entries(prices).map(([symbol, close]) => ({ symbol, close, bar_end: cutoff })),
});
const row = (symbol: string, price: number) =>
  ({ symbol, name: symbol, sector: "X", price, market_cap: null, pe_ratio: null });
const history = (lines: Record<string, number[]>) => ({
  ...snapshot,
  bySymbol: new Map(Object.entries(lines).map(([symbol, today]) => [symbol, { today, week: [], weekDays: [] }])),
});
const baselines = readBaselines([
  stored("close", "2026-12-10T20:55:00Z", { UP: 100, HELD: 100, DOWN: 100, FLAT: 100 }),
  stored("movers", "2026-12-11T14:35:00Z", { UP: 105, HELD: 103, DOWN: 90, FLAT: 101 }),
]);
const rows = [row("UP", 104), row("HELD", 102), row("DOWN", 95), row("FLAT", 99)];

test("lists a gap that traded back to the last close, even if it left again", () => {
  const lines = history({ UP: [105, 100, 104], HELD: [103, 100.01, 102], DOWN: [90, 101, 95], FLAT: [101, 99] });
  const found = findClosedGaps(rows, lines, baselines, snapshot);
  assert.ok("stocks" in found);
  assert.deepEqual(found.stocks.map((item) => item.symbol), ["DOWN", "UP"]);
  assert.equal(found.gapped, 3);
});

test("gives a reason when no gap can be checked", () => {
  for (const lines of [undefined, null, history({})]) {
    assert.ok("reason" in findClosedGaps(rows, lines, baselines, snapshot));
  }
  assert.ok("reason" in findClosedGaps(rows, history({}), null, snapshot));
});
