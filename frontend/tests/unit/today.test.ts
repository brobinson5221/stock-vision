import assert from "node:assert/strict";
import test from "node:test";
import { findRecoveries, outdated } from "../../src/features/private/today.ts";

const snapshot = { session_date: "2026-12-11", cutoff: "2026-12-11T16:00:00Z" };
const row = (symbol: string, price: number | null) =>
  ({ symbol, name: symbol, sector: "X", price, market_cap: null, pe_ratio: null });
const history = (lines: Record<string, number[]>) => ({
  ...snapshot,
  bySymbol: new Map(Object.entries(lines).map(([symbol, today]) => [symbol, { today, week: [], weekDays: [] }])),
});

test("ranks by the climb from the lowest collected price", () => {
  const found = findRecoveries(
    [row("SMALL", 11), row("BIG", 12), row("ATLOW", 8), row("LAGS", 20), row("ONE", 30), row("NONE", null)],
    history({ SMALL: [12, 10, 11], BIG: [10, 8, 12], ATLOW: [9, 8], LAGS: [1, 19], ONE: [30] }),
    snapshot,
  );
  assert.ok("stocks" in found);
  assert.deepEqual(found.stocks.map((item) => item.row.symbol), ["BIG", "SMALL"]);
  assert.equal(found.stocks[0].climb, 0.5);
  assert.equal(found.total, 2);
});

test("keeps the 25 biggest and counts the rest", () => {
  const names = Array.from({ length: 30 }, (_, index) => `S${index}`);
  const found = findRecoveries(
    names.map((name) => row(name, 11)), history(Object.fromEntries(names.map((name) => [name, [10, 11]]))), snapshot,
  );
  assert.ok("stocks" in found);
  assert.equal(found.stocks.length, 25);
  assert.equal(found.total, 30);
});

test("gives a reason instead of an empty list", () => {
  const rows = [row("A", 10)];
  const first = history({ A: [10] });
  for (const [lines, shown] of [
    [undefined, snapshot], [null, snapshot], [first, null], [first, snapshot],
    [first, { ...snapshot, cutoff: "2026-12-11T16:05:00Z" }],
    [{ ...first, session_date: "2026-12-10" }, snapshot],
  ] as const) {
    assert.ok("reason" in findRecoveries(rows, lines, shown));
  }
});

test("refreshes the held inputs when comparison prices arrive after the lines", () => {
  const held = { history: {}, rows: [], baselines: undefined as object | undefined };
  assert.equal(outdated(undefined, held), true);
  assert.equal(outdated(held, { ...held }), false);
  assert.equal(outdated(held, { ...held, baselines: {} }), true);
});
