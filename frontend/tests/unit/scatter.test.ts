import assert from "node:assert/strict";
import { test } from "node:test";
import { axis, scatter } from "../../src/features/private/scatter.ts";

const of = (values: Record<string, number>) => (symbol: string) => values[symbol];

test("leaves out stocks missing either number, and zero on a log axis", () => {
  const plot = scatter(["A", "B", "C", "D"], of({ A: 1, B: 2, C: 3 }), false, of({ A: 10, B: 0, D: 5 }), true);
  assert.deepEqual(plot.dots.map((dot) => dot.symbol), ["A"]);
  assert.equal(plot.missing, 3);
});

test("a few extreme values go to the edge without squashing the rest", () => {
  const symbols = Array.from({ length: 101 }, (_, index) => `S${index}`);
  const x = (symbol: string) => (symbol === "S100" ? 1e6 : Number(symbol.slice(1)));
  const plot = scatter(symbols, x, false, () => 1, false);
  assert.equal(plot.dots[100].left, 1);
  assert.equal(plot.dots[100].beyond, true);
  assert.equal(plot.dots[50].left, 0.5);
  // Two at each end fall outside the 2nd to 98th percentile.
  assert.equal(plot.beyond, 4);
  // All equal: nothing to spread, so the middle.
  assert.equal(plot.dots[0].up, 0.5);
});

test("a log axis keeps every value inside, spaced by multiples", () => {
  const scale = axis([1, 10, 100], true);
  assert.equal(scale.at(10), 0.5);
  assert.equal(scale.value(1), 100);
});
