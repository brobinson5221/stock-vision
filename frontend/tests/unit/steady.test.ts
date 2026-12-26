import assert from "node:assert/strict";
import test from "node:test";
import { findClimbers } from "../../src/features/private/steady.ts";

const snapshot = { session_date: "2026-12-11", cutoff: "2026-12-11T21:00:00Z" };
const row = (symbol: string, today: number[]) =>
  ({ symbol, name: symbol, sector: "X", price: today[today.length - 1], market_cap: null, pe_ratio: null });
const find = (lines: Record<string, number[]>) => findClimbers(
  Object.entries(lines).map(([symbol, today]) => row(symbol, today)),
  { ...snapshot, bySymbol: new Map(Object.entries(lines).map(([s, today]) => [s, { today, week: [], weekDays: [] }])) },
  snapshot,
);
// Twelve prices climbing 100 to 111 in even steps.
const even = Array.from({ length: 12 }, (_, index) => 100 + index);

test("keeps even climbs, biggest rise first, and drops jumps, dips and one-half days", () => {
  const found = find({
    EVEN: even,
    MORE: even.map((value) => 2 * value - 100),
    JUMP: [100, 100.5, 101, 101.5, 102, 102.5, 108, 108.5, 109, 109.5, 110, 111],
    DIP: [100, 102, 104, 106, 108, 103, 104, 106, 107, 109, 110, 111],
    EARLY: [100, 102, 104, 106, 108, 110, 110, 110, 110, 110, 110, 111],
    LATE: [100, 100, 100, 100, 100, 100, 102, 104, 106, 108, 110, 111],
    SMALL: even.map((value) => 100 + (value - 100) / 20),
    SHORT: even.slice(1),
  });
  assert.ok("stocks" in found);
  assert.deepEqual(found.stocks.map((item) => item.row.symbol), ["MORE", "EVEN"]);
  assert.equal(found.total, 2);
});

test("gives a reason when nothing can be compared", () => {
  assert.ok("reason" in find({ SHORT: [100, 110] }));
  assert.ok("reason" in findClimbers([], null, snapshot));
});
