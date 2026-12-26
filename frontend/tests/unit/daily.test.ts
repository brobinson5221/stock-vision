import assert from "node:assert/strict";
import { test } from "node:test";
import { dailySymbol } from "../../src/features/private/daily.ts";

test("picks one company per date and shows every company before repeating", () => {
  const symbols = ["CCC", "AAA", "BBB", "DDD"];
  const days = ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"];
  const picks = days.map((day) => dailySymbol(symbols, day));
  assert.deepEqual([...picks].sort(), ["AAA", "BBB", "CCC", "DDD"]);
  assert.equal(dailySymbol([...symbols].reverse(), days[0]), picks[0]);
  assert.equal(dailySymbol([], days[0]), undefined);
});
