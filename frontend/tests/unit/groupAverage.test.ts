import assert from "node:assert/strict";
import test from "node:test";
import { groupMoves } from "../../src/features/private/groupAverage.ts";

const changes = new Map([["A", 2], ["B", -1], ["D", 3]]);

test("averages each group over its comparable stocks, with the ungrouped last", () => {
  assert.deepEqual(groupMoves(["D", "A", "B", "C"], { A: "Core", B: "Core", C: "Later" }, changes), [
    { group: "Core", change: 0.5, compared: 2, total: 2 },
    { group: "Later", change: undefined, compared: 0, total: 1 },
    { group: "", change: 3, compared: 1, total: 1 },
  ]);
});

test("is empty without groups", () => {
  assert.deepEqual(groupMoves(["A", "B"], {}, changes), []);
  assert.deepEqual(groupMoves([], {}, changes), []);
});
