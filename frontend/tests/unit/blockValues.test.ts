import assert from "node:assert/strict";
import test from "node:test";
import { measureValues, third } from "../../src/features/private/blockValues.ts";

const snapshot = { session_date: "2026-12-11" } as Parameters<typeof measureValues>[4];
const row = (symbol: string, price: number | null, pe_ratio: number | null = null) =>
  ({ symbol, name: symbol, sector: "Energy", price, market_cap: null, pe_ratio });
const history = { session_date: "2026-12-11", bySymbol: new Map([
  ["A", { today: [], week: [100, 105], weekDays: [2, 1] }],
  ["LATE", { today: [], week: [100], weekDays: [1] }],
]) };

test("five sessions covers only stocks with the whole period, from the shown session", () => {
  const rows = [row("A", 110), row("LATE", 110), row("NONE", null)];
  assert.deepEqual([...measureValues("week", rows, undefined, history, snapshot)], [["A", 10]]);
  assert.equal(measureValues("week", rows, undefined, { ...history, session_date: "2026-12-10" }, snapshot).size, 0);
});

test("leaves out stocks without a value, and places the rest in thirds", () => {
  const rows = [row("A", 1, 10), row("B", 1)];
  assert.deepEqual([...measureValues("pe", rows, undefined, null, snapshot)], [["A", 10]]);
  assert.equal(measureValues("close", rows, undefined, null, snapshot).size, 0);
  assert.deepEqual([1, 2, 3].map((value) => third(value, [1, 2, 3])), [1, 2, 3]);
});
