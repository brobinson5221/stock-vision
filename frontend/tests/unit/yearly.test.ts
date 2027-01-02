import assert from "node:assert/strict";
import { test } from "node:test";
import { bars, readYearly } from "../../src/features/private/yearly.ts";

const fetched_at = "2026-12-10T22:00:00Z";
const years = [["2024-12-31", null, -1.5], ["2025-12-31", 10, 0]];

test("stored years are read, with empty figures kept empty", () => {
  assert.deepEqual(readYearly({ yearly: years, fetched_at })!.years, [
    { ended: "2024-12-31", sales: null, profit: -1.5 }, { ended: "2025-12-31", sales: 10, profit: 0 },
  ]);
  assert.deepEqual(readYearly(null), { years: [], fetched: 0 });
  assert.deepEqual(readYearly({ yearly: null, fetched_at })!.years, []);
});

test("anything unexpected is unreadable, never half a chart", () => {
  for (const bad of [
    { yearly: years }, { yearly: years, fetched_at: "soon" }, { yearly: "x", fetched_at },
    { yearly: {}, fetched_at }, { yearly: [[...years[0], 1]], fetched_at }, { yearly: [null], fetched_at },
    { yearly: [["2025", 1, 1]], fetched_at }, { yearly: [["2025-99-99", 1, 1]], fetched_at },
    { yearly: [["2025-12-31", "1", 1]], fetched_at }, { yearly: [["2025-12-31", 1, Infinity]], fetched_at },
    { yearly: Array(6).fill(years[1]), fetched_at },
  ]) assert.equal(readYearly(bad), null, JSON.stringify(bad));
});

test("bars stand on a zero line that leaves room for losses", () => {
  assert.deepEqual(bars([5, 10]), { zero: 100, bars: [
    { y: 50, height: 50, loss: false }, { y: 0, height: 100, loss: false },
  ] });
  assert.deepEqual(bars([10, -10, null]), { zero: 50, bars: [
    { y: 0, height: 50, loss: false }, { y: 50, height: 50, loss: true }, null,
  ] });
  assert.deepEqual(bars([-4, -2]), { zero: 0, bars: [
    { y: 0, height: 100, loss: true }, { y: 0, height: 50, loss: true },
  ] });
  for (const flat of [bars([0, 0]), bars([null, null]), bars([])]) {
    for (const bar of flat.bars) assert.ok(bar === null || (bar.height === 0 && Number.isFinite(bar.y)));
    assert.ok(Number.isFinite(flat.zero));
  }
});
