import assert from "node:assert/strict";
import test from "node:test";
import { readInsiders } from "../../src/features/private/insiders.ts";

const trade = { name: "Made Up Person", kind: "buy", date: "2026-12-01", filed: "2026-12-03", shares: 100, price: 10.5 };
const totals = { buys: 1, bought: 1050, sales: 0, sold: 0 };
const row = { items: [trade], totals, fetched_at: "2026-12-11T21:30:00Z" };

test("reads a stored row", () => {
  assert.deepEqual(readInsiders(row), { fetched: Date.parse(row.fetched_at), trades: [trade], totals });
});

test("no stored row is not loaded yet, which differs from no trades", () => {
  assert.deepEqual(readInsiders(null), {});
  assert.deepEqual(readInsiders({ ...row, items: [] })?.trades, []);
});

test("skips a trade it cannot show", () => {
  const bad = [
    null, "text", { ...trade, name: "" }, { ...trade, name: 7 }, { ...trade, kind: "award" },
    { ...trade, date: "soon" }, { ...trade, date: "2026-13-45" }, { ...trade, filed: null },
    { ...trade, shares: 0 }, { ...trade, shares: -1 }, { ...trade, shares: "100" },
    { ...trade, price: 0 }, { ...trade, price: Number.POSITIVE_INFINITY }, { ...trade, price: null },
  ];
  assert.deepEqual(readInsiders({ ...row, items: [...bad, trade] })?.trades, [trade]);
});

test("refuses a row whose totals, list or date cannot be trusted", () => {
  for (const bad of [
    { ...row, items: {} }, { ...row, totals: null }, { ...row, totals: { ...totals, sold: -1 } },
    { ...row, totals: { ...totals, buys: "1" } }, { ...row, totals: { buys: 1 } }, { ...row, fetched_at: "soon" },
    {},
  ]) assert.equal(readInsiders(bad), null, JSON.stringify(bad));
});
