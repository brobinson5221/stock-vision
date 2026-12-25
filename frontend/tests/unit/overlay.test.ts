import assert from "node:assert/strict";
import { test } from "node:test";
import { overlay } from "../../src/features/private/overlay.ts";

// Made-up prices.
const day = (session_date: string, closes: Record<string, number>) =>
  ({ session_date, cutoff: `${session_date}T21:00:00Z`, closes: new Map(Object.entries(closes)) });
const days = [
  day("2026-12-09", { AAA: 1 }),
  day("2026-12-10", { AAA: 100, BBB: 50 }),
  day("2026-12-11", { AAA: 110 }),
  day("2026-12-14", { AAA: 120, BBB: 40 }),
];

test("starts every line on the first session that has all of them", () => {
  const found = overlay(days, ["AAA", "BBB", "AAA", "NONE"]);
  assert.ok("lines" in found);
  assert.deepEqual(found.sessions, ["2026-12-10", "2026-12-11", "2026-12-14"]);
  assert.deepEqual(found.missing, ["NONE"]);
  assert.deepEqual(found.lines.map((line) => [line.symbol, line.changes.map((value) => value && Math.round(value))]),
    [["AAA", [0, 10, 20]], ["BBB", [0, null, -20]]]);
});

test("says so with fewer than two sessions to draw", () => {
  for (const found of [overlay(days.slice(0, 2), ["AAA", "BBB"]), overlay(days, ["NONE"]), overlay([], ["AAA"])]) {
    assert.ok("reason" in found);
  }
});
