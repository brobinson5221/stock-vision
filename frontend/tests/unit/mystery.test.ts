import assert from "node:assert/strict";
import { test } from "node:test";
import { addGuess, cleanScore, newRound } from "../../src/features/private/mystery.ts";

const symbols = ["AAA", "BBB", "CCC", "DDD", "EEE"];
const days = [1, 2, 3].map((day) => ({
  session_date: `2026-12-0${day}`, cutoff: `2026-12-0${day}T21:00:00Z`,
  // EEE has only two sessions, so it is never used.
  closes: new Map(symbols.slice(0, day === 1 ? 4 : 5).map((symbol, index) => [symbol, day + index])),
}));

test("a round has the answer once among four stocks with enough sessions", () => {
  for (let seed = 0; seed < 20; seed++) {
    let step = seed;
    const round = newRound(days, symbols, "AAA", () => ((step++ * 7) % 20) / 20)!;
    assert.notEqual(round.symbol, "AAA");
    assert.equal(new Set(round.choices).size, 4);
    assert.ok(round.choices.includes(round.symbol));
    assert.ok(!round.choices.includes("EEE"));
    assert.equal(round.values.length, 3);
    assert.deepEqual([round.from, round.to], ["2026-12-01", "2026-12-03"]);
  }
  assert.equal(newRound(days, symbols.slice(0, 3)), null);
  assert.equal(newRound(days.slice(0, 2), symbols), null);
});

test("keeps score and drops damaged counts", () => {
  let score = cleanScore(undefined);
  for (const correct of [true, true, false, true]) score = addGuess(score, correct);
  assert.deepEqual(score, { right: 3, played: 4, streak: 1, best: 2 });
  assert.deepEqual(cleanScore(score), score);
  for (const bad of [{ ...score, right: 9 }, { ...score, streak: -1 }, "x", null]) {
    assert.deepEqual(cleanScore(bad), { right: 0, played: 0, streak: 0, best: 0 });
  }
});
