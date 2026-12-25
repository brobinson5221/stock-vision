import assert from "node:assert/strict";
import test from "node:test";
import { findBreakouts, readOpeningRange } from "../../src/features/private/openingRange.ts";

const snapshot = { session_date: "2026-12-11", cutoff: "2026-12-11T18:00:00Z" };
const row = (symbol: string, price: number, older_bar: unknown = null) =>
  ({ symbol, name: symbol, sector: "X", price, older_bar, market_cap: null, pe_ratio: null }) as never;
const range = (symbol: string, prices = 6) => ({ symbol, session_date: "2026-12-11", low: 100, high: 110, prices });
const stored = readOpeningRange(["UP", "DOWN", "INSIDE", "EDGE", "THIN", "OLD"].map((s) => range(s, s === "THIN" ? 4 : 5)))!;

test("lists prices past the first half hour's range, leaving out thin and old ones", () => {
  const found = findBreakouts(
    [row("UP", 121), row("DOWN", 90), row("INSIDE", 105), row("EDGE", 110), row("THIN", 130), row("OLD", 130, "x")],
    snapshot, stored,
  );
  assert.ok("above" in found);
  assert.deepEqual(found.above.stocks.map((item) => [item.row.symbol, item.past]), [["UP", 0.1]]);
  assert.deepEqual(found.below.stocks.map((item) => [item.row.symbol, item.past]), [["DOWN", -0.1]]);
  assert.equal(found.left, 2);
});

test("gives a reason instead of an empty list", () => {
  const rows = [row("UP", 121)];
  for (const [at, ranges] of [
    [{ ...snapshot, cutoff: "2026-12-11T15:00:00Z" }, stored],
    [{ ...snapshot, session_date: "2026-12-14", cutoff: "2026-12-14T18:00:00Z" }, stored],
    [snapshot, readOpeningRange([])!],
    [snapshot, readOpeningRange([range("UP", 3)])!],
  ] as const) {
    assert.ok("reason" in findBreakouts(rows, at, ranges));
  }
  assert.equal(readOpeningRange([{ ...range("UP"), low: "1" }]), null);
});
