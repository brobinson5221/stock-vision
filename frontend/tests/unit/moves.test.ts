import assert from "node:assert/strict";
import test from "node:test";
import { readMoves } from "../../src/features/private/moves.ts";

const row = (symbol: string, move: number | null, usual: number | null, samples = 300) =>
  ({ symbol, cutoff: "2026-12-11T16:00:00+00:00", move, usual, samples });

test("flags a move of at least three times the usual one, either way", () => {
  const moves = readMoves([
    row("UP", 0.6, 0.2), row("DOWN", -1, 0.2), row("CALM", 0.59, 0.2), row("NEW", 5, 0.2, 49),
    row("FLAT", 5, 0), row("NONE", null, 0.2),
  ]);
  assert.equal(moves?.cutoff, Date.parse("2026-12-11T16:00:00Z"));
  assert.deepEqual([...moves!.bySymbol].map(([symbol, { unusual }]) => [symbol, unusual && Math.round(unusual * 10) / 10]),
    [["UP", 3], ["DOWN", 5], ["CALM", null], ["NEW", null], ["FLAT", null]]);
});

test("reads nothing from an unexpected shape", () => {
  assert.equal(readMoves({}), null);
  assert.equal(readMoves([{ ...row("A", 1, 1), usual: "1" }]), null);
});
