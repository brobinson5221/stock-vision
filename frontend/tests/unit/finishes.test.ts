import assert from "node:assert/strict";
import test from "node:test";
import { dayState, findFinishes } from "../../src/features/private/finishes.ts";

const snapshot = { session_date: "2026-12-11", cutoff: "2026-12-11T21:00:00Z" };
const row = (symbol: string, price: number | null) =>
  ({ symbol, name: symbol, sector: "X", price, market_cap: null, pe_ratio: null });
const history = (lines: Record<string, number[]>) => ({
  ...snapshot,
  bySymbol: new Map(Object.entries(lines).map(([symbol, today]) => [symbol, { today, week: [], weekDays: [] }])),
});

test("splits the stocks near each end of their range, wider days first", () => {
  const found = findFinishes(
    [row("TOP", 20), row("WIDE", 40), row("EDGE", 19), row("MID", 15), row("BOTTOM", 10), row("FLAT", 5), row("LAGS", 9)],
    history({
      TOP: [10, 20], WIDE: [10, 40], EDGE: [10, 20, 19], MID: [10, 20, 15], BOTTOM: [20, 10], FLAT: [5, 5], LAGS: [1, 8],
    }),
    snapshot,
  );
  assert.ok("strong" in found);
  assert.deepEqual(found.strong.stocks.map((item) => item.row.symbol), ["WIDE", "TOP", "EDGE"]);
  assert.deepEqual(found.weak.stocks.map((item) => item.row.symbol), ["BOTTOM"]);
});

test("keeps 25 and counts the rest", () => {
  const names = Array.from({ length: 30 }, (_, index) => `S${index}`);
  const found = findFinishes(
    names.map((name) => row(name, 11)), history(Object.fromEntries(names.map((name) => [name, [10, 11]]))), snapshot,
  );
  assert.ok("strong" in found);
  assert.equal(found.strong.stocks.length, 25);
  assert.equal(found.strong.total, 30);
  assert.equal(found.weak.total, 0);
});

test("gives a reason when nothing can be compared", () => {
  assert.ok("reason" in findFinishes([row("A", 10)], history({ A: [10] }), snapshot));
  assert.ok("reason" in findFinishes([row("A", 10)], null, snapshot));
});

test("calls the day finished only after the close with the last sweep in", () => {
  const close = Date.parse("2026-12-11T21:00:00Z");
  assert.equal(dayState(close - 1, snapshot), "open");
  assert.equal(dayState(close, snapshot), "finished");
  assert.equal(dayState(close, { ...snapshot, cutoff: "2026-12-11T18:00:00Z" }), "stopped early");
});
