import assert from "node:assert/strict";
import { test } from "node:test";
import { easternInstant, previousSession, sessionOn } from "../../src/features/private/market.ts";
import { findQuiet, type RangeDay, readRanges } from "../../src/features/private/quiet.ts";

type Range = [number, number, number];
/** Well after every day used here. */
const LATER = Date.parse("2026-12-11T22:00:00Z");

/** The `count` full sessions up to and including `to`, newest first. */
function fullDates(count: number, to = "2026-12-11"): string[] {
  const dates = [to];
  let date = to;
  while (dates.length < count) {
    const session = previousSession(date)!;
    date = session.date;
    if (session.close - session.open === 6.5 * 60 * 60_000) dates.push(date);
  }
  return dates;
}

const close = (date: string) => new Date((sessionOn(date) as { close: number }).close).toISOString();

/** A range from a low of 100: `percent` 2 is a 2% day. */
const range = (percent: number, prices = 13): Range => [100, 100 + percent, prices];

/** `recent` for the latest five days, `before` for the ten older ones. */
function days(stocks: Record<string, [recent: number, before: number]>, dates = fullDates(15)): RangeDay[] {
  return dates.map((session_date, age) => ({
    session_date,
    cutoff: close(session_date),
    ranges: Object.fromEntries(Object.entries(stocks).map(([symbol, [recent, before]]) =>
      [symbol, range(age < 5 ? recent : before)])),
  }));
}

function found(input: RangeDay[]) {
  const result = findQuiet(input, LATER);
  assert.ok(!("stored" in result), "expected a list");
  return result;
}

const symbols = (input: RangeDay[]) => found(input).ranked.map((stock) => stock.symbol);

test("lists ranges at three quarters of before or less, smallest share first", () => {
  const result = found(days({ EDGE: [3, 4], NOT: [3.1, 4], HALF: [1, 2], WIDER: [4, 2] }));
  assert.deepEqual(result.ranked.map((stock) => stock.symbol), ["HALF", "EDGE"]);
  assert.equal(result.shrunk, 2);
  assert.equal(Math.round(result.typical! * 1e6), 762500);
  assert.equal(Math.round(result.ranked[0].recent * 1000) / 1000, 0.01);
  assert.equal(Math.round(result.ranked[0].earlier * 1000) / 1000, 0.02);
});

test("keeps an exact three quarters that division rounds up", () => {
  // Ranges of 3.06% and 4.08%, whose quotient is 0.7500000000000009 in floating point.
  assert.deepEqual(symbols(days({ AAA: [3.06, 4.08] })), ["AAA"]);
});

test("uses the middle day, so one big day cannot make a stock look quiet", () => {
  const input = days({ AAA: [2, 2] });
  input[9].ranges.AAA = range(60);
  assert.deepEqual(symbols(input), []);
  input[2].ranges.AAA = range(0.01);
  assert.deepEqual(symbols(input), []);
});

test("is not moved by a split between two days", () => {
  const input = days({ AAA: [1, 2] });
  for (const day of input.slice(0, 7)) day.ranges.AAA = day.ranges.AAA.map((v, i) => i < 2 ? v / 4 : v) as Range;
  assert.equal(found(input).ranked[0].ratio, 0.5);
});

test("needs fifteen full days", () => {
  assert.deepEqual(findQuiet(days({ AAA: [1, 2] }, fullDates(14)), LATER), { stored: 14 });
  assert.deepEqual(findQuiet([], LATER), { stored: 0 });
  assert.equal(found(days({ AAA: [1, 2] })).ranked.length, 1);
});

test("does not count shortened, running, stopped or closed days", () => {
  const input = days({ AAA: [1, 2] });
  const extra = (session_date: string, cutoff: string): RangeDay =>
    ({ session_date, cutoff, ranges: { AAA: range(50) } });
  const noisy = [
    ...input,
    // The day after Thanksgiving closes at 1:00 PM.
    extra("2026-11-27", new Date(easternInstant("2026-11-27", 13, 0)).toISOString()),
    // Still trading at 3:30 PM.
    extra("2026-12-14", new Date(easternInstant("2026-12-14", 15, 30)).toISOString()),
    // A Saturday.
    extra("2026-12-12", "2026-12-12T21:00:00Z"),
    // Past the calendar.
    extra("2031-01-06", "2031-01-06T21:00:00Z"),
  ];
  assert.deepEqual(found(noisy), found(input));
});

test("counts a day whose last sweep is one interval early, and not two", () => {
  const input = days({ AAA: [1, 2] });
  input[0].cutoff = new Date(easternInstant("2026-12-11", 15, 55)).toISOString();
  assert.equal(found(input).to, "2026-12-11");
  input[0].cutoff = new Date(easternInstant("2026-12-11", 15, 50)).toISOString();
  assert.deepEqual(findQuiet(input, LATER), { stored: 14 });
});

test("leaves out a stock without enough prices on every day", () => {
  const input = days({ AAA: [1, 2], THIN: [1, 2], GONE: [1, 2], ENOUGH: [1, 2] });
  input[3].ranges.THIN = range(1, 10);
  delete input[12].ranges.GONE;
  input[3].ranges.ENOUGH = range(1, 11);
  const result = found(input);
  assert.deepEqual(result.ranked.map((stock) => stock.symbol), ["AAA", "ENOUGH"]);
  assert.equal(result.leftOut, 2);
});

test("a day collected only in part for every stock is skipped and counted as missed", () => {
  const input = days({ AAA: [1, 2] }, fullDates(16));
  input[4].ranges.AAA = range(1, 5);
  const result = found(input);
  assert.equal(result.missed, 1);
  assert.equal(result.from, fullDates(16)[15]);
});

test("says how many market days are missing, and not holidays or short days", () => {
  // This span crosses Thanksgiving and the short day after it.
  assert.equal(found(days({ AAA: [1, 2] })).missed, 0);
  const dates = fullDates(17).filter((_, at) => at !== 2 && at !== 8);
  assert.equal(found(days({ AAA: [1, 2] }, dates)).missed, 2);
});

test("says when the newest days were not collected", () => {
  const input = days({ AAA: [1, 2] });
  const missed = (now: number) => {
    const result = findQuiet(input, now);
    assert.ok(!("stored" in result));
    return result.missed;
  };
  // Monday the 14th counts once its last sweep has had time to arrive, the weekend never.
  assert.equal(missed(easternInstant("2026-12-12", 12, 0)), 0);
  assert.equal(missed(easternInstant("2026-12-14", 16, 5)), 0);
  assert.equal(missed(easternInstant("2026-12-14", 16, 12)), 1);
  assert.equal(missed(easternInstant("2026-12-17", 12, 0)), 3);
});

test("takes the newest fifteen whatever order they arrive in", () => {
  const input = days({ AAA: [1, 2] }, fullDates(15));
  const old = fullDates(18).slice(15).map((session_date) =>
    ({ session_date, cutoff: close(session_date), ranges: { AAA: range(90) } }));
  assert.deepEqual(found([...old, ...input].reverse()), found(input));
});

test("cannot compare a stock that never moved, and says when none can be compared", () => {
  assert.equal(found(days({ FLAT: [0, 0], AAA: [1, 2] })).leftOut, 1);
  const none = found(days({ FLAT: [0, 0] }));
  assert.deepEqual([none.typical, none.ranked, none.leftOut], [null, [], 1]);
});

test("shows twenty and says how many shrank", () => {
  const many = Object.fromEntries(Array.from({ length: 25 }, (_, at) => [`S${at + 10}`, [1, 2] as [number, number]]));
  const result = found(days(many));
  assert.equal(result.ranked.length, 20);
  assert.equal(result.shrunk, 25);
  assert.equal(result.ranked[0].symbol, "S10");
});

test("reads only the shape the view returns", () => {
  const good = { session_date: "2026-12-11", cutoff: "2026-12-11T21:00:00Z", ranges: { AAA: [1, 2, 13] } };
  assert.deepEqual(readRanges([good]), [good]);
  assert.deepEqual(readRanges([]), []);
  const bad = [
    null, {}, [null], [{ ...good, session_date: 5 }], [{ ...good, session_date: "today" }],
    [{ ...good, cutoff: "later" }], [{ ...good, ranges: null }], [{ ...good, ranges: [] }],
    [{ ...good, ranges: { AAA: [1, 2] } }], [{ ...good, ranges: { AAA: [2, 1, 13] } }],
    [{ ...good, ranges: { AAA: [0, 1, 13] } }], [{ ...good, ranges: { AAA: ["1", 2, 13] } }],
  ];
  for (const value of bad) assert.equal(readRanges(value), null, JSON.stringify(value));
});

test("does not count the last day before it has closed", () => {
  const input = days({ AAA: [1, 2] }, fullDates(16));
  input[0].cutoff = new Date(easternInstant("2026-12-11", 15, 55)).toISOString();
  const at = (minute: number, hour = 15) => {
    const result = findQuiet(input, easternInstant("2026-12-11", hour, minute));
    assert.ok(!("stored" in result));
    return result.to;
  };
  assert.equal(at(56), "2026-12-10");
  assert.equal(at(0, 16), "2026-12-11");
});
