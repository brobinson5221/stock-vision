import assert from "node:assert/strict";
import { test } from "node:test";
import { weekAhead, weekAheadDates } from "../../src/features/private/ahead.ts";

// Wednesday January 6, 2027, before the open.
const NOW = Date.parse("2027-01-06T13:00:00Z");
const watched = new Set(["AAA", "BBB"]);
const earnings = (...rows: [string, string, string][]) => ({
  from: "2027-01-04", to: "2027-01-22", fetched_at: "2027-01-05T21:00:00Z",
  rows: rows.map(([symbol, date, hour]) => ({ symbol, date, hour })),
});
const dividends = (ex_date: string, payable_date: string | null, more: object = {}) => ({
  fetched_at: "2027-01-05T21:00:00Z",
  rows: [{ symbol: "AAA", ex_date, payable_date, rate: 0.25, special: false, ...more }],
});
const lines = (list: ReturnType<typeof weekAhead>) => list.map(({ date, symbol, what }) => `${date} ${symbol ?? "-"} ${what}`);

test("runs from today to six days on, Eastern", () => {
  assert.deepEqual(weekAheadDates(NOW), { first: "2027-01-06", last: "2027-01-12" });
  assert.deepEqual(weekAheadDates(Date.parse("2027-01-06T03:00:00Z")), { first: "2027-01-05", last: "2027-01-11" });
});

test("lists watched earnings in the window and the economic days, in date order", () => {
  const list = weekAhead(NOW, watched, earnings(
    ["BBB", "2027-01-12", "amc"], ["AAA", "2027-01-08", "bmo"], ["AAA", "2027-01-05", "amc"],
    ["AAA", "2027-01-13", ""], ["ZZZ", "2027-01-08", "amc"],
  ), null);
  assert.deepEqual(lines(list), [
    "2027-01-08 - Jobs report, 8:30 AM ET.",
    "2027-01-08 AAA Earnings report expected. Before the open.",
    "2027-01-12 BBB Earnings report expected. After the close.",
  ]);
});

test("names the last day to buy, the ex-dividend day and the payment", () => {
  assert.deepEqual(lines(weekAhead(NOW, watched, null, dividends("2027-01-11", "2027-01-12"))).filter((line) => line.includes("AAA")), [
    "2027-01-08 AAA Last day to buy for the $0.25 dividend.",
    "2027-01-11 AAA Ex-dividend day for the $0.25 dividend.",
    "2027-01-12 AAA The $0.25 dividend is paid.",
  ]);
  const special = lines(weekAhead(NOW, watched, null, dividends("2027-01-11", null, { special: true })));
  assert.ok(special.some((line) => line.endsWith("Ex-dividend day for the $0.25 special dividend.")));
});

test("drops a last day to buy whose session has closed", () => {
  const evening = Date.parse("2027-01-06T22:00:00Z");
  assert.deepEqual(lines(weekAhead(evening, watched, null, dividends("2027-01-07", null))).filter((line) => line.includes("AAA")),
    ["2027-01-07 AAA Ex-dividend day for the $0.25 dividend."]);
});

test("still lists a payment after the ex-date has passed", () => {
  assert.deepEqual(lines(weekAhead(NOW, watched, null, dividends("2026-12-14", "2027-01-07"))).filter((line) => line.includes("AAA")),
    ["2027-01-07 AAA The $0.25 dividend is paid."]);
});

test("an empty watchlist and unloaded sources leave only the economic days", () => {
  assert.deepEqual(lines(weekAhead(NOW, new Set(), earnings(["AAA", "2027-01-08", "bmo"]), dividends("2027-01-08", null))),
    ["2027-01-08 - Jobs report, 8:30 AM ET."]);
  assert.deepEqual(weekAhead(NOW, watched, undefined, undefined).length, 1);
});
