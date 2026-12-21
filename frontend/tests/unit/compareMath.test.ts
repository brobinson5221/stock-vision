import assert from "node:assert/strict";
import { test } from "node:test";
import { capPosition, median, peBin, pePosition } from "../../src/features/screener/compareMath.ts";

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
