import assert from "node:assert/strict";
import test from "node:test";
import { readBaselines } from "../../src/features/private/changes.ts";
import { relativeStrength, sectorMoves } from "../../src/features/private/sectors.ts";

const snapshot = { session_date: "2026-12-11" } as Parameters<typeof sectorMoves>[2];
const row = (symbol: string, sector: string, price: number | null, older_bar = false) =>
  ({ symbol, name: symbol, sector, price, older_bar, market_cap: null, pe_ratio: null });
const stored = (cutoff: string, symbols: string[]) => readBaselines([{
  screen: "close", session_date: cutoff.slice(0, 10), cutoff,
  rows: symbols.map((symbol) => ({ symbol, close: 100, bar_end: cutoff })),
}]);
// Thursday December 10, 2026 closes at 21:00 UTC.
const CLOSE = "2026-12-10T20:55:00Z";

test("takes each sector's median, largest rise first, and skips what it cannot compare", () => {
  const rows = [
    row("A", "Energy", 101), row("B", "Energy", 102), row("C", "Energy", 110), row("D", "Utilities", 99),
    row("OLD", "Utilities", 50, true), row("NONE", "Materials", null), row("NEW", "Materials", 105),
    row("X", "Unclassified", 130),
  ];
  const moves = sectorMoves(rows, stored(CLOSE, ["A", "B", "C", "D", "OLD", "NONE", "X"]), snapshot);
  assert.deepEqual(moves?.sectors.map(({ sector, change }) => [sector, Math.round(change * 100) / 100]), [["Energy", 2], ["Utilities", -1]]);
});

test("drops a sector when fewer than half its stocks can be compared", () => {
  const rows = [row("A", "Energy", 101), row("B", "Energy", null), row("C", "Energy", null)];
  assert.equal(sectorMoves(rows, stored(CLOSE, ["A", "B", "C"]), snapshot), undefined);
});

test("shows nothing without the previous session's close", () => {
  const rows = [row("A", "Energy", 101)];
  assert.equal(sectorMoves(rows, stored("2026-12-09T20:55:00Z", ["A"]), snapshot), undefined);
  assert.equal(sectorMoves(rows, stored("2026-12-10T17:00:00Z", ["A"]), snapshot), undefined);
  assert.equal(sectorMoves(rows, null, snapshot), undefined);
});

test("measures each stock against the median stock and its sector's", () => {
  const rows = [row("A", "Energy", 101), row("B", "Energy", 103), row("C", "Utilities", 99), row("X", "Unclassified", 110), row("NONE", "Utilities", null)];
  const moves = sectorMoves(rows, stored(CLOSE, ["A", "B", "C", "X"]), snapshot)!;
  const strength = relativeStrength(rows, moves);
  const rounded = (symbol: string) => Object.values(strength.get(symbol)!).map((v) => v === undefined ? v : Math.round(v * 100) / 100);
  // Median of 1, 3 and -1 is 1: X has no sector row, so it is not one of the S&P stocks.
  assert.deepEqual(rounded("A"), [0, -1]);
  assert.deepEqual(rounded("C"), [-2, 0]);
  assert.deepEqual(rounded("X"), [9, undefined]);
  assert.equal(strength.get("NONE"), undefined);
});

test("leaves extra stocks, which have no sector row, out of the market median", () => {
  const rows = [row("A", "Energy", 101), row("B", "Energy", 102), row("X", "Unclassified", 150), row("Y", "Unclassified", 160)];
  const moves = sectorMoves(rows, stored(CLOSE, ["A", "B", "X", "Y"]), snapshot)!;
  assert.equal(Math.round(moves.market! * 100) / 100, 1.5);
  // Each extra is still measured against that median, and has no sector to compare with.
  const extra = relativeStrength(rows, moves).get("X")!;
  assert.equal(Math.round(extra.market! * 100) / 100, 48.5);
  assert.equal(extra.sector, undefined);
});

test("does not let extra stocks stand in for missing S&P prices", () => {
  const rows = [row("A", "Energy", 101), row("B", "Materials", null), row("C", "Materials", null), row("D", "Materials", null),
    row("X", "Unclassified", 150), row("Y", "Unclassified", 160)];
  assert.equal(sectorMoves(rows, stored(CLOSE, ["A", "X", "Y"]), snapshot)!.market, undefined);
});
