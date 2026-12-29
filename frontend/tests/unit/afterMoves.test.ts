import assert from "node:assert/strict";
import { test } from "node:test";
import { afterMoves } from "../../src/features/private/afterMoves.ts";
import type { Day } from "../../src/features/private/backtest.ts";
import { splitFactor, type Splits } from "../../src/features/private/splits.ts";

// Real NYSE sessions of December 2026: weekends and the 25th are not sessions.
const DATES = [
  "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10",
  "2026-12-11", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-21", "2026-12-22",
  "2026-12-23", "2026-12-24", "2026-12-28",
];
const NOW = Date.parse("2026-12-28T20:00:00Z");
const splits: Splits = { fetched_at: "2026-12-27T22:00:00Z", rows: [] };

/** Days ending on the 28th from daily percents; the first close is 100. */
function days(moves: number[], dates = DATES.slice(-moves.length - 1)): Day[] {
  let close = 100;
  return dates.map((session_date, index) => {
    if (index) close *= 1 + moves[index - 1] / 100;
    return { session_date, cutoff: `${session_date}T21:00:00Z`, closes: new Map([["AAA", close]]) };
  });
}

function result(values: Day[], list: Splits | null | undefined = splits, now = NOW) {
  const found = afterMoves("AAA", values, list, now);
  assert.ok(!("reason" in found), "reason" in found ? found.reason : "");
  return found;
}

function reason(values: Day[], list: Splits | null | undefined = splits, now = NOW) {
  const found = afterMoves("AAA", values, list, now);
  assert.ok("reason" in found);
  return found.reason;
}

// Drops of 3% followed by +1%, +2% and -1%, then today's 3% drop.
const THREE = [-3, 1, 0, 0, 0, 0, -3, 2, 0, 0, 0, 0, -3, -1, 0, 0, 0, -3];

test("summarizes what followed each earlier similar drop", () => {
  const found = result(days(THREE));
  assert.equal(found.day, "2026-12-28");
  assert.equal(found.move, -3);
  assert.deepEqual([found.low, found.high, found.cases, found.looked], [2, 4.5, 3, 17]);
  assert.deepEqual(found.after.map(({ sessions, count, rose, fell }) => [sessions, count, rose, fell]),
    [[1, 3, 2, 1], [3, 3, 2, 1], [5, 2, 2, 0]]);
  assert.deepEqual(found.after[0].summary, { middle: 1, worst: -1, best: 2 });
  assert.equal(found.after[2].summary, undefined); // Two cases are too few.
});

test("only moves of the same direction and similar size count", () => {
  // Today +3%: +2% and +4.5% are inside, +1.9%, +4.6% and -3% are not.
  const found = result(days([2.001, 4.499, 1.9, 4.6, -3, 0, 3]));
  assert.equal(found.cases, 2);
});

test("an outcome never uses the day of the move being judged", () => {
  // The only earlier drop is the day before: nothing after it may be counted.
  const found = result(days([0, 0, -3, -3]));
  assert.equal(found.cases, 1);
  assert.deepEqual(found.after.map((after) => after.count), [0, 0, 0]);
  // Two sessions before: one later session is usable, but not two.
  assert.deepEqual(result(days([-3, 1, -3])).after.map((after) => after.count), [1, 0, 0]);
});

test("days after the judged move change nothing, because the latest stored day is the one judged", () => {
  const all = days(THREE);
  const earlier = result(all.slice(0, 14)); // Judged on the 13th change, a -3% drop.
  assert.equal(earlier.cases, 2);
  assert.deepEqual(earlier.after.map((after) => after.count), [2, 2, 2]);
});

test("a missing session is never counted across", () => {
  const all = days(THREE);
  // Without the day after the first drop, it has no outcome, and the next day has no daily change.
  const found = result(all.filter((_, index) => index !== 2));
  assert.equal(found.cases, 3);
  assert.equal(found.looked, 15);
  assert.equal(found.after[0].count, 2);
  // A gap three sessions on stops the 3 and 5 session outcomes only.
  const later = result(all.filter((_, index) => index !== 4));
  assert.deepEqual(later.after.map((after) => after.count), [3, 2, 1]);
});

test("a stock without a price that day is skipped, not treated as unchanged", () => {
  const all = days(THREE);
  all[2].closes.delete("AAA");
  const found = result(all);
  assert.equal(found.after[0].count, 2);
  assert.equal(found.looked, 15);
  all[all.length - 2].closes.delete("AAA");
  assert.match(reason(all), /Not enough days/);
});

test("splits are adjusted in the daily change and in what followed", () => {
  const all = days(THREE);
  // A 4-for-1 split on the day after the first drop: stored prices are a quarter from then on.
  for (const day of all.slice(2)) day.closes.set("AAA", day.closes.get("AAA")! / 4);
  const list = { ...splits, rows: [{ symbol: "AAA", ex_date: all[2].session_date, old_rate: 1, new_rate: 4 }] };
  const found = result(all, list);
  assert.equal(found.cases, 3);
  assert.deepEqual(found.after[0].summary, { middle: 1, worst: -1, best: 2 });
  // Unadjusted, the split day reads as a 75% drop.
  assert.equal(result(all).after[0].summary?.worst, -74.75);
  assert.equal(splitFactor(list, "AAA", all[2].session_date, all[3].session_date), 1);
  assert.equal(splitFactor(list, "BBB", all[0].session_date, all[3].session_date), 1);
});

test("sessions older than the split list reaches are left out", () => {
  // Fetched Dec 27: 90 days back is Sep 28, so a case dated before it is not looked at.
  const old = days([-3], ["2026-09-24", "2026-09-25"]);
  const found = result([...old, ...days(THREE)]);
  assert.equal(found.cases, 3);
  assert.equal(found.looked, 17);
});

test("says why when there is nothing to show", () => {
  assert.match(reason(days(THREE), null), /split list isn’t available/);
  assert.ok("reason" in afterMoves("AAA", days(THREE), undefined, NOW));
  assert.match(reason(days(THREE), splits, Date.parse("2027-01-04T20:00:00Z")), /out of date/);
  assert.match(reason([]), /Not enough days/);
  assert.match(reason(days([])), /Not enough days/);
  assert.match(reason(days([-3])), /no earlier daily change/);
  assert.match(reason(days([-3, 1.99])), /under 2%/);
});

test("reports no earlier case rather than inventing one", () => {
  const found = result(days([0.5, -0.5, 8]));
  assert.equal(found.cases, 0);
});

test("closes older than the prices on screen are not judged", () => {
  const found = afterMoves("AAA", days(THREE), splits, NOW, "2026-12-29T15:00:00Z");
  assert.ok("reason" in found && /older than the prices on screen/.test(found.reason));
  // The same instant, however it is written, and newer closes are current.
  for (const shown of ["2026-12-28T16:00:00-05:00", "2026-12-28T15:00:00Z"]) {
    assert.ok(!("reason" in afterMoves("AAA", days(THREE), splits, NOW, shown)));
  }
});

test("moves exactly at the stated limits count", () => {
  const at = (closes: number[]) => closes.map((close, index): Day => {
    const session_date = DATES.slice(-closes.length)[index];
    return { session_date, cutoff: `${session_date}T21:00:00Z`, closes: new Map([["AAA", close]]) };
  });
  // 16.50 to 16.83 is +2%, which binary division puts just under it.
  assert.equal(result(at([16.5, 16.5, 16.83])).move, 2);
  // Today +3%: exactly +2% and +4.5% are both similar.
  assert.equal(result(at([16.5, 16.83, 20, 20.9, 30, 30.9])).cases, 2);
});

test("an open or cut-short session is never compared as a whole day", () => {
  const live = days(THREE);
  // 11 a.m. on the 28th, with a 10% jump so far: the 24th (an early close) stays the last finished day.
  live[live.length - 1] = { ...live[live.length - 1], cutoff: "2026-12-28T16:00:00Z", closes: new Map([["AAA", 500]]) };
  assert.match(reason(live), /Dec 24, 2026, was under 2%/);
  // Collection stopped early two sessions before the judged one: it is a gap, not a close.
  const short = days(THREE);
  short[4] = { ...short[4], cutoff: `${short[4].session_date}T17:00:00Z` };
  assert.deepEqual(result(short).after.map((after) => after.count), [3, 2, 1]);
});

test("an unchanged price across a split is neither a rise nor a fall", () => {
  const all = days([-3, 0, -3]);
  all[1].closes.set("AAA", 3.03);
  all[2].closes.set("AAA", 1.01);
  all[3].closes.set("AAA", 0.9797);
  all[0].closes.set("AAA", 3.1237);
  const list = { ...splits, rows: [{ symbol: "AAA", ex_date: all[2].session_date, old_rate: 1, new_rate: 3 }] };
  const [next] = result(all, list).after;
  assert.deepEqual([next.count, next.rose, next.fell], [1, 0, 0]);
});
