import assert from "node:assert/strict";
import { test } from "node:test";
import { change, line, readHistory } from "../../src/features/private/history.ts";

const row = { symbol: "AAPL", session_date: "2026-12-11", today: [10, 11], week: [8, 10, 11], week_days: [2, 1, 1] };

test("reads history rows and refuses anything unexpected", () => {
  assert.deepEqual(readHistory([row])?.bySymbol.get("AAPL"), { today: [10, 11], week: [8, 10, 11], weekDays: [2, 1, 1] });
  assert.equal(readHistory(null), null);
  assert.equal(readHistory([{ ...row, today: ["10"] }]), null);
  assert.equal(readHistory([{ ...row, week_days: [1] }]), null);
});

test("works out the change and the line, marking where a later session starts", () => {
  assert.equal(change([10, 11]), 10);
  assert.equal(change([10]), null);
  const drawn = line([8, 10, 12], [2, 1, 1], 100, 24);
  assert.equal(drawn.points, "2,22 50,12 98,2");
  assert.deepEqual(drawn.breaks, [50]);
  assert.equal(line([5, 5], [], 100, 24).points, "2,12 98,12");
});
