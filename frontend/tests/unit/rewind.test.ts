import assert from "node:assert/strict";
import test from "node:test";
import { halfHours, readPrices, rowsAt } from "../../src/features/private/rewind.ts";

const snapshot = (cutoff: string) => ({ session_open: "2026-12-11T14:30:00Z", cutoff }) as never;

test("offers only the half hours that ended before the shown prices", () => {
  assert.deepEqual(halfHours(snapshot("2026-12-11T14:55:00Z")), []);
  assert.deepEqual(halfHours(snapshot("2026-12-11T15:00:00Z")), []);
  assert.deepEqual(halfHours(snapshot("2026-12-11T16:05:00Z")),
    ["2026-12-11T15:00:00.000Z", "2026-12-11T15:30:00.000Z", "2026-12-11T16:00:00.000Z"]);
  assert.equal(halfHours(snapshot("2026-12-11T21:00:00Z")).length, 12);
});

test("refuses another session's prices and unusable ones", () => {
  const row = { symbol: "SYN01", session_date: "2026-12-11", close: 10 };
  assert.deepEqual([...readPrices([row], "2026-12-11")!], [["SYN01", 10]]);
  assert.equal(readPrices([row], "2026-12-14"), null);
  assert.equal(readPrices([{ ...row, close: 0 }], "2026-12-11"), null);
  assert.equal(readPrices([row, { ...row, session_date: "2026-12-14" }], "2026-12-11"), null);
  assert.equal(readPrices([{ ...row, close: "10" }], "2026-12-11"), null);
  assert.equal(readPrices([null], "2026-12-11"), null);
  assert.equal(readPrices({ message: "no" }, "2026-12-11"), null);
  assert.equal(readPrices([], "2026-12-11")?.size, 0);
});

test("a stock with no price then has none, not the latest one", () => {
  const rows = [{ symbol: "SYN01", price: 12, older_bar: true }, { symbol: "SYN02", price: 20, older_bar: false }] as never;
  assert.deepEqual(rowsAt(rows, new Map([["SYN01", 11]])).map((row) => [row.price, row.older_bar]), [[11, false], [null, false]]);
});

test("an early close and a clock change still end on a half hour before the shown prices", () => {
  const early = { session_open: "2026-11-27T14:30:00+00:00", cutoff: "2026-11-27T18:00:00+00:00" } as never;
  assert.equal(halfHours(early).at(-1), "2026-11-27T17:30:00.000Z");
  // Daylight time: the session opens an hour earlier in UTC.
  const summer = { session_open: "2026-06-01T13:30:00Z", cutoff: "2026-06-01T14:05:00Z" } as never;
  assert.deepEqual(halfHours(summer), ["2026-06-01T14:00:00.000Z"]);
});
