import assert from "node:assert/strict";
import { test } from "node:test";
import { indexesAreOld, readIndexes } from "../../src/features/private/indexes.ts";

const at = (stamp: string) => Date.parse(stamp);
const fund = (symbol: string, more: object = {}) =>
  ({ symbol, price: 101, previous: 100, day: "2026-12-11", as_of: "2026-12-11T15:44:00+00:00", ...more });
const rows = (more: object = {}) => ({ rows: [fund("DIA"), fund("SPY", more), fund("QQQ")] });

test("reads the three funds in the page's order with their change", () => {
  const read = readIndexes(rows({ price: 99 }))!;
  assert.deepEqual(read.funds.map(({ symbol, name }) => [symbol, name]),
    [["SPY", "S&P 500"], ["QQQ", "Nasdaq-100"], ["DIA", "Dow"]]);
  assert.equal(read.funds[0].change.toFixed(2), "-1.00");
  assert.equal(read.funds[1].change.toFixed(2), "1.00");
});

test("reads the outside funds after the index funds, in the page's order", () => {
  const read = readIndexes({ rows: [fund("GLD"), fund("DIA"), fund("TLT", { price: 99 }), fund("SPY"), fund("USO"), fund("QQQ")] })!;
  assert.deepEqual(read.funds.map(({ symbol }) => symbol), ["SPY", "QQQ", "DIA"]);
  assert.deepEqual(read.outside.map(({ symbol, name }) => [symbol, name]),
    [["TLT", "Treasury bond fund"], ["USO", "Oil fund"], ["GLD", "Gold fund"]]);
  assert.equal(read.outside[0].change.toFixed(2), "-1.00");
  assert.deepEqual(readIndexes(rows())!.outside, []);
});

test("leaves out only the outside fund it cannot read", () => {
  for (const more of [{ price: 0 }, { price: "101" }, { previous: null }, { day: "soon" }, { as_of: "soon" }]) {
    const read = readIndexes({ rows: [fund("SPY"), fund("QQQ"), fund("DIA"), fund("TLT", more), fund("GLD")] })!;
    assert.equal(read.funds.length, 3);
    assert.deepEqual(read.outside.map(({ symbol }) => symbol), ["GLD"]);
  }
  // Outside funds never stand in for an index fund.
  assert.equal(readIndexes({ rows: [fund("SPY"), fund("QQQ"), fund("TLT"), fund("USO"), fund("GLD")] }), null);
});

test("dates the strip by an outside fund's older price too", () => {
  const old = fund("USO", { as_of: "2026-12-11T15:00:00+00:00" });
  assert.equal(readIndexes({ rows: [fund("SPY"), fund("QQQ"), fund("DIA"), old] })!.asOf, at("2026-12-11T15:00:00Z"));
  // One that cannot be read does not date the strip.
  const bad = { ...old, price: 0 };
  assert.equal(readIndexes({ rows: [fund("SPY"), fund("QQQ"), fund("DIA"), bad] })!.asOf, at("2026-12-11T15:44:00Z"));
});

test("dates the strip by its oldest price", () => {
  const read = readIndexes(rows({ as_of: "2026-12-11T15:00:00+00:00" }))!;
  assert.equal(read.asOf, at("2026-12-11T15:00:00Z"));
  assert.equal(read.atClose, false);
});

test("counts a trade after the close as the close", () => {
  const late = { as_of: "2026-12-11T23:30:00+00:00" };
  const read = readIndexes({ rows: [fund("SPY", late), fund("QQQ", late), fund("DIA", late)] })!;
  assert.equal(read.asOf, at("2026-12-11T21:00:00Z"));
  assert.equal(read.atClose, true);
  // Before Monday's open the newest trade is Monday's, the day's price still Friday's.
  const early = { as_of: "2026-12-14T13:00:00+00:00" };
  assert.equal(readIndexes({ rows: [fund("SPY", early), fund("QQQ", early), fund("DIA", early)] })!.asOf,
    at("2026-12-11T21:00:00Z"));
});

test("refuses anything it cannot read", () => {
  for (const bad of [null, undefined, {}, { rows: "SPY" }, { rows: [] }, { rows: [fund("SPY"), fund("QQQ")] },
    { rows: [null, fund("QQQ"), fund("DIA")] }]) {
    assert.equal(readIndexes(bad), null);
  }
  for (const more of [{ price: 0 }, { price: "101" }, { price: null }, { previous: -1 }, { previous: Infinity },
    { day: 5 }, { day: "soon" }, { as_of: "soon" }, { as_of: null }, { symbol: "IWM" }]) {
    assert.equal(readIndexes(rows(more)), null);
  }
});

test("is old only once newer prices are due", () => {
  // Friday 2026-12-11; the session is 14:30 to 21:00 UTC.
  const old = (asOf: string, now: string) => indexesAreOld(at(asOf), at(now));
  assert.equal(old("2026-12-11T15:44:00Z", "2026-12-11T16:03:00Z"), false);
  assert.equal(old("2026-12-11T15:44:00Z", "2026-12-11T16:30:00Z"), true);
  // Just after the open, the last session's close is still the newest there can be.
  assert.equal(old("2026-12-10T21:00:00Z", "2026-12-11T15:00:00Z"), false);
  assert.equal(old("2026-12-10T21:00:00Z", "2026-12-11T15:06:00Z"), true);
  // The close fetch arrives after the close; the last sweep's figures pass until then.
  assert.equal(old("2026-12-11T20:43:00Z", "2026-12-11T21:17:00Z"), false);
  assert.equal(old("2026-12-11T20:43:00Z", "2026-12-11T21:40:00Z"), true);
  // A weekend keeps Friday's close.
  assert.equal(old("2026-12-11T21:00:00Z", "2026-12-13T18:00:00Z"), false);
  assert.equal(old("2026-12-10T21:00:00Z", "2026-12-13T18:00:00Z"), true);
  // December 24 closes at 1 PM Eastern, and 25 is a holiday.
  assert.equal(old("2026-12-24T18:00:00Z", "2026-12-25T20:00:00Z"), false);
  assert.equal(old("2026-12-24T17:00:00Z", "2026-12-25T20:00:00Z"), true);
});

test("judges nothing past the calendar's years", () => {
  assert.equal(indexesAreOld(0, at("2099-06-01T18:00:00Z")), false);
});
