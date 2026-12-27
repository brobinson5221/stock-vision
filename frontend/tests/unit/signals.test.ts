import assert from "node:assert/strict";
import test from "node:test";
import { findSignals, type SignalInputs } from "../../src/features/private/signals.ts";

const cutoff = "2026-12-11T18:00:00Z";
const snapshot = { session_date: "2026-12-11", cutoff } as never;
const row = (symbol: string, price: number | null) =>
  ({ symbol, name: symbol, sector: "X", price, market_cap: null, pe_ratio: null });
const lines = (today: Record<string, number[]>, at = cutoff) => ({
  session_date: "2026-12-11", cutoff: at,
  bySymbol: new Map(Object.entries(today).map(([symbol, prices]) => [symbol, { today: prices, week: prices, weekDays: prices.map(() => 1) }])),
});
const moves = (unusual: Record<string, number | null>, at = cutoff) => ({
  cutoff: Date.parse(at),
  bySymbol: new Map(Object.entries(unusual).map(([symbol, times]) => [symbol, { move: 1, unusual: times }])),
});
const inputs = (changes: Partial<SignalInputs>): SignalInputs => ({
  rows: [], history: lines({}), baselines: null, snapshot, moves: null, range: null, hour: null, days: null, ...changes,
});

test("counts a new high with an unusual move, without also counting it as near the high", () => {
  const found = findSignals(inputs({
    rows: [row("BOTH", 110), row("ONE", 120)],
    history: lines({ BOTH: [100, 110], ONE: [130, 90, 120] }),
    moves: moves({ BOTH: 4, ONE: null }),
  }));
  assert.ok("stocks" in found);
  assert.deepEqual(found.stocks.map(({ row: { symbol } }) => symbol), ["BOTH"]);
  assert.deepEqual(found.stocks[0].signals, ["New day high", "Big climb from the day’s low", "Unusual 5-minute move up"]);
  assert.ok(!found.stocks[0].signals.includes("Near the day’s high"));
  assert.ok(found.missing.includes("opening gaps"));
  assert.ok(!found.missing.includes("unusual 5-minute moves"));
});

test("leaves out, and names, what belongs to another sweep than the shown prices", () => {
  const later = "2026-12-11T18:05:00Z";
  const found = findSignals(inputs({
    rows: [row("A", 110)],
    history: lines({ A: [100, 110] }),
    moves: moves({ A: 4 }, later),
    hour: { latest: Date.parse(later), start: { cutoff, prices: new Map([["A", 100]]) } },
  }));
  assert.ok("stocks" in found);
  assert.ok(found.missing.includes("unusual 5-minute moves"));
  assert.ok(found.missing.includes("past hour"));
  assert.ok(found.stocks[0].signals.every((signal) => !/hour|Unusual/.test(signal)));
});

test("says it cannot compare when nothing can be worked out, never that no stock matched", () => {
  for (const changes of [
    { snapshot: null },
    { history: null },
    { history: undefined },
    { history: lines({ A: [1, 2] }, "2026-12-11T17:55:00Z") },
    { history: null, moves: moves({ A: 4 }) },
    { rows: [row("A", null)], history: lines({ A: [1, 2] }) },
  ]) {
    const found = findSignals(inputs({ rows: [row("A", 2)], ...changes }));
    assert.ok("reason" in found, JSON.stringify(Object.keys(changes)));
  }
});

test("survives a zero price, a repeated row and a symbol nothing knows", () => {
  const found = findSignals(inputs({
    rows: [row("ZERO", 0), row("A", 110), row("GONE", 5)],
    history: lines({ ZERO: [0, 0], A: [100, 110], OTHER: [1, 2] }),
    moves: moves({ OTHER: 9, A: 3 }),
  }));
  assert.ok("stocks" in found);
  assert.deepEqual(found.stocks.map(({ row: { symbol } }) => symbol), ["A"]);
});

test("keeps the 25 on the most lists and counts the rest", () => {
  const names = Array.from({ length: 30 }, (_, index) => `S${String(index).padStart(2, "0")}`);
  const found = findSignals(inputs({
    rows: names.map((name) => row(name, 110)),
    history: lines(Object.fromEntries(names.map((name) => [name, [100, 110]]))),
    moves: moves(Object.fromEntries(names.map((name) => [name, 5]))),
  }));
  assert.ok("stocks" in found);
  assert.equal(found.total, 30);
  assert.equal(found.stocks.length, 25);
});
