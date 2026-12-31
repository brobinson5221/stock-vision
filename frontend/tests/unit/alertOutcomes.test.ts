import assert from "node:assert/strict";
import { test } from "node:test";
import { outcomes, sessionAfter } from "../../src/features/private/alertOutcomes.ts";
import type { Alert } from "../../src/features/private/chartMarks.ts";
import { easternInstant } from "../../src/features/private/market.ts";

const day = (session_date: string, closes: Record<string, number>) => ({
  session_date, cutoff: `${session_date}T21:00:00Z`, closes: new Map(Object.entries(closes)),
});
const alert = (subject = "AAA", date = "2026-12-04", side: Alert["side"] = "above"): Alert =>
  ({ subject, side, level: side === "up" || side === "down" ? null : 5, day: date });
// Friday Dec 4, then the five sessions of the next week, and one more.
const WEEK = ["2026-12-04", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-14"];
const days = WEEK.map((date, index) => day(date, { AAA: 100 + index * 10 }));
const after = (date: string, hour = 16) => easternInstant(date, hour, 0);
const run = (over: Partial<Parameters<typeof outcomes>[0]> = {}) =>
  outcomes({ alerts: [alert()], days, rows: [], splits: undefined, now: after("2026-12-14"), ...over })[0];

test("counts NYSE sessions, over weekends and holidays", () => {
  assert.equal(sessionAfter("2026-12-04", 1), "2026-12-07");
  assert.equal(sessionAfter("2026-12-04", 5), "2026-12-11");
  assert.equal(sessionAfter("2026-12-24", 1), "2026-12-28"); // Christmas and a weekend.
  assert.equal(sessionAfter("2026-12-31", 1), "2027-01-04"); // Into the next year.
  assert.equal(sessionAfter("2030-01-02", 1), undefined);
});

test("measures from the alert day's last price to each later session", () => {
  const { next, fifth, latest } = run();
  assert.deepEqual(next, { percent: 10, on: "2026-12-07" });
  assert.deepEqual(fifth, { percent: 50, on: "2026-12-11" });
  assert.deepEqual(latest, { percent: 60, on: "2026-12-14" });
});

test("a fall and no change keep their sign", () => {
  const flat = [day("2026-12-04", { AAA: 100 }), day("2026-12-07", { AAA: 90 }), day("2026-12-08", { AAA: 100 })];
  const { next, latest } = run({ days: flat, now: after("2026-12-08") });
  assert.deepEqual(next, { percent: -10, on: "2026-12-07" });
  assert.deepEqual(latest, { percent: 0, on: "2026-12-08" });
});

test("a session still open is not an outcome yet", () => {
  const open = run({ now: after("2026-12-07", 15) });
  assert.equal(open.next, "waiting");
  assert.equal(open.latest, "waiting");
  assert.deepEqual(run({ now: after("2026-12-07") }).next, { percent: 10, on: "2026-12-07" });
  // The latest finished session is used while a later one is open.
  assert.deepEqual(run({ now: after("2026-12-14", 12) }).latest, { percent: 50, on: "2026-12-11" });
});

test("an alert from today has nothing after it", () => {
  const today = run({ alerts: [alert("AAA", "2026-12-14")] });
  assert.deepEqual([today.next, today.fifth, today.latest], ["waiting", "waiting", "waiting"]);
});

test("a price that is not stored is said, never filled from another day", () => {
  // The session after the alert was not stored; the fifth still is.
  const gap = run({ days: days.filter((one) => one.session_date !== "2026-12-07") });
  assert.equal(gap.next, "none");
  assert.deepEqual(gap.fifth, { percent: 50, on: "2026-12-11" });
  // The alert's own day is older than the history.
  const old = run({ days: days.slice(1) });
  assert.deepEqual([old.next, old.fifth, old.latest], ["none", "none", "none"]);
  // The stock is gone from a later day.
  const removed = run({ days: [...days.slice(0, -1), day("2026-12-14", { BBB: 1 })] });
  assert.equal(removed.latest, "none");
  assert.equal(run({ alerts: [alert("ZZZ")] }).next, "none");
  assert.equal(run({ days: [] }).next, "none");
  assert.equal(run({ alerts: [alert("AAA", "2030-01-02")], now: after("2026-12-14") }).next, "none");
});

test("a split after the alert does not look like a fall", () => {
  const split = [day("2026-12-04", { AAA: 100 }), day("2026-12-07", { AAA: 26 }), day("2026-12-08", { AAA: 27 })];
  const splits = (...rows: [string, string, number, number][]) => ({
    fetched_at: "2026-12-08T22:00:00Z",
    rows: rows.map(([symbol, ex_date, old_rate, new_rate]) => ({ symbol, ex_date, old_rate, new_rate })),
  });
  const given = { days: split, now: after("2026-12-08") };
  assert.deepEqual(run({ ...given, splits: splits(["AAA", "2026-12-07", 1, 4]) }).next, { percent: 4, on: "2026-12-07" });
  assert.deepEqual(run({ ...given, splits: splits(["AAA", "2026-12-07", 1, 4]) }).latest, { percent: 8, on: "2026-12-08" });
  // Another stock's split, one on the alert's own day, and one still to come change nothing.
  for (const other of [["BBB", "2026-12-07"], ["AAA", "2026-12-04"], ["AAA", "2026-12-09"]]) {
    assert.deepEqual(run({ ...given, splits: splits([other[0], other[1], 1, 4]) }).next, { percent: -74, on: "2026-12-07" });
  }
  assert.deepEqual(run({ ...given, splits: null }).next, { percent: -74, on: "2026-12-07" });
});

test("a sector moves as its middle stock, when at least half have both prices", () => {
  const rows = ["AAA", "BBB", "CCC", "DDD"].map((symbol) => ({ symbol, sector: "Energy" }));
  rows.push({ symbol: "EEE", sector: "Utilities" });
  const two = [
    day("2026-12-04", { AAA: 100, BBB: 100, CCC: 100, DDD: 100, EEE: 100 }),
    day("2026-12-07", { AAA: 101, BBB: 102, CCC: 109, EEE: 200 }),
    day("2026-12-08", { AAA: 90, BBB: 98 }),
    day("2026-12-09", { AAA: 90 }),
  ];
  const sector = (date: string) => run({
    alerts: [alert("Energy", "2026-12-04", "up")], rows, days: two.filter((one) => one.session_date <= date),
    now: after(date),
  }).latest;
  assert.deepEqual(sector("2026-12-07"), { percent: 2, on: "2026-12-07" }); // Three of four: the middle one.
  assert.deepEqual(sector("2026-12-08"), { percent: -6, on: "2026-12-08" }); // Two of four: between them.
  assert.equal(sector("2026-12-09"), "none"); // One of four cannot speak for it.
  assert.equal(run({ alerts: [alert("Nowhere", "2026-12-04", "down")], rows }).next, "none");
});

test("keeps the log's order and every alert", () => {
  const alerts = [alert("AAA", "2026-12-11"), alert("ZZZ"), alert("AAA")];
  const list = outcomes({ alerts, days, rows: [], splits: undefined, now: after("2026-12-14") });
  assert.deepEqual(list.map((one) => one.alert), alerts);
});
