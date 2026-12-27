import assert from "node:assert/strict";
import { test } from "node:test";
import { readSplits, splitNotes, splitsAreOld } from "../../src/features/private/splits.ts";

const row = (ex_date: string, old_rate: number, new_rate: number) => ({ symbol: "SYN01", ex_date, old_rate, new_rate });
const fetched_at = "2026-12-15T22:00:00Z";

test("words forward, reverse, announced and repeated splits", () => {
  const rows = [row("2026-12-18", 50, 1), row("2026-12-01", 1, 4)];
  const splits = readSplits({ rows, fetched_at });
  assert.ok(splits);
  assert.equal(splitNotes(splits, "2026-12-16").get("SYN01"), "4-for-1 split Dec 1, 1-for-50 split due Dec 18");
});

test("tells no stored list apart from a damaged one", () => {
  assert.equal(readSplits(null), null);
  for (const damaged of [
    {}, { rows: [], fetched_at: "soon" }, { rows: {}, fetched_at },
    { rows: [null], fetched_at }, { rows: [row("2026-13-45", 1, 2)], fetched_at },
    { rows: [row("2026-12-01", 0, 2)], fetched_at }, { rows: [row("2026-12-01", 1, Infinity)], fetched_at },
  ]) assert.equal(readSplits(damaged), undefined);
});

test("a list not fetched for over four days is old", () => {
  const splits = { rows: [], fetched_at };
  assert.equal(splitsAreOld(splits, Date.parse("2026-12-19T21:00:00Z")), false);
  assert.equal(splitsAreOld(splits, Date.parse("2026-12-20T21:00:00Z")), true);
});
