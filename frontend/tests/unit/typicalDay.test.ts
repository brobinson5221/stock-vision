import assert from "node:assert/strict";
import { test } from "node:test";
import { MARKS, readTypicalDay, stretches } from "../../src/features/private/typicalDayMath.ts";

const rows = MARKS.map((_, mark) => ({ mark, days: 25, move: mark / 10 }));

test("reads one row for each mark, in any order", () => {
  assert.deepEqual(readTypicalDay([...rows].reverse()), { days: 25, moves: rows.map((row) => row.move) });
  assert.deepEqual(readTypicalDay([]), { days: 0, moves: [] });
});

test("refuses anything unexpected", () => {
  const swap = (change: object) => [{ ...rows[0], ...change }, ...rows.slice(1)];
  for (const bad of [
    null, {}, "rows", rows.slice(1), [...rows, rows[0]], [null, ...rows.slice(1)],
    swap({ mark: 1 }), swap({ mark: 14 }), swap({ mark: -1 }), swap({ mark: 0.5 }), swap({ mark: "0" }),
    swap({ days: 24 }), swap({ days: 0 }), swap({ days: "25" }),
    swap({ move: "1" }), swap({ move: null }), swap({ move: Number.NaN }),
    rows.map((row) => ({ ...row, days: 0 })),
  ]) assert.equal(readTypicalDay(bad), null, JSON.stringify(bad));
});

test("finds the strongest and weakest step between neighbouring times", () => {
  // A jump to 10:00 that fades at 2:30, so the best step is not the highest point.
  const moves = [0, 0.5, 0.5, 0.6, 0.6, 0.6, 0.7, 0.7, 0.8, 0.9, 0.2, 0.3, 0.3, 0.4];
  const { best, worst } = stretches(moves);
  assert.deepEqual([best.from, best.to, best.move], ["9:35", "10:00", 0.5]);
  assert.deepEqual([worst.from, worst.to, worst.move.toFixed(2)], ["2:00", "2:30", "-0.70"]);
});

test("a day that only falls still has a strongest stretch", () => {
  const { best, worst } = stretches(MARKS.map((_, mark) => (mark === 13 ? -14 : -mark)));
  assert.equal(best.move, -1);
  assert.deepEqual([worst.from, worst.to, worst.move], ["3:30", "3:55", -2]);
});
