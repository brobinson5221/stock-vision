import assert from "node:assert/strict";
import { test } from "node:test";
import { barSpan, capPosition, median, percentBelow, rank, peBin, pePosition } from "../../src/features/screener/compareMath.ts";

test("median ignores missing values and averages an even count", () => {
  assert.equal(median([3, null, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(median([null]), null);
});

test("P/E bins are 5 wide, and values outside 0 to 60 fall in the end bins", () => {
  assert.deepEqual([-3, 0, 4.99, 5, 24.6, 60, 900].map(peBin), [0, 0, 0, 1, 4, 11, 11]);
});

test("chart positions stay between 0 and 1", () => {
  assert.equal(pePosition(30), 0.5);
  assert.equal(pePosition(-1), 0);
  assert.equal(pePosition(500), 1);
  assert.equal(capPosition(1e9, 1e9, 1e11), 0);
  assert.equal(capPosition(1e10, 1e9, 1e11), 0.5);
  assert.equal(capPosition(1e9, 1e9, 1e9), 0.5);
});

test("bars share one scale around zero, so negative values still show", () => {
  assert.deepEqual(barSpan(50, [50, 100]), { start: 0, width: 0.5 });
  assert.deepEqual(barSpan(-4, [-4, -20]), { start: 0.8, width: 0.2 });
  assert.deepEqual(barSpan(10, [-30, 10]), { start: 0.75, width: 0.25 });
  assert.deepEqual(barSpan(null, [null, null]), { start: 0, width: 0 });
});

test("ranks from the largest and says what share is lower, ignoring missing values", () => {
  assert.deepEqual(rank(30, [10, 30, null, 40, 30]), { place: 2, of: 4 });
  assert.equal(percentBelow(30, [10, 30, null, 40, 30]), 25);
  assert.equal(percentBelow(1, [null]), 0);
});
