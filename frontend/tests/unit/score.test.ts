import assert from "node:assert/strict";
import test from "node:test";
import { readBaselines } from "../../src/features/private/changes.ts";
import { cleanChoices, movesSinceClose, rank } from "../../src/features/private/score.ts";

const row = (symbol: string, pe_ratio: number | null, market_cap: number | null = 1e9) =>
  ({ symbol, name: symbol, sector: "x", price: 11, market_cap, pe_ratio });
const only = (pe: number, size = 0) => cleanChoices({ move: { weight: 0 }, pe: { weight: pe }, size: { weight: size } });

test("ranks a low P/E first and leaves out missing, zero and negative ones", () => {
  const rows = [row("LOW", 5), row("HIGH", 50), row("MID", 20), row("NONE", null), row("LOSS", -3), row("ZERO", 0)];
  const { ranked, left } = rank(rows, new Map(), only(2));
  assert.deepEqual(ranked.map((stock) => [stock.row.symbol, stock.score]), [["LOW", 100], ["MID", 50], ["HIGH", 0]]);
  assert.deepEqual(left.map((stock) => [stock.row.symbol, ...stock.why]),
    [["NONE", "no P/E"], ["LOSS", "P/E is zero or negative"], ["ZERO", "P/E is zero or negative"]]);
  // With P/E off they are ranked like any other stock.
  assert.equal(rank(rows, new Map(), only(0, 1)).ranked.length, 6);
});

test("weights the parts and lets equal values share their points", () => {
  const rows = [row("A", 10, 1e9), row("B", 20, 3e9), row("C", 20, 2e9)];
  const { ranked } = rank(rows, new Map(), only(3, 1));
  assert.deepEqual(ranked.map((stock) => [stock.row.symbol, stock.score]), [["A", 75], ["B", 43.75], ["C", 31.25]]);
  assert.deepEqual(rank(rows, new Map(), only(0)), { ranked: [], left: [] });
});

test("measures the move from the previous session's close, and says why when it can't", () => {
  const cutoff = "2026-12-10T20:55:00Z";
  const baselines = readBaselines([{ screen: "close", session_date: "2026-12-10", cutoff,
    rows: [{ symbol: "A", close: 10, bar_end: cutoff }] }]);
  const snapshot = { session_date: "2026-12-11" } as Parameters<typeof movesSinceClose>[2];
  const { moves, reason } = movesSinceClose([row("A", 1), row("B", 1)], baselines, snapshot);
  assert.equal(reason, undefined);
  assert.deepEqual([...moves], [["A", 10]]);
  assert.match(movesSinceClose([], null, snapshot).reason!, /unavailable/);
});

test("replaces damaged saved choices with the defaults", () => {
  assert.deepEqual(cleanChoices({ move: { weight: 9, higher: "yes" }, pe: null }), cleanChoices(undefined));
});
