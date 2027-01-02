import assert from "node:assert/strict";
import { test } from "node:test";
import type { Day } from "../../src/features/private/backtest.ts";
import { sessionOn } from "../../src/features/private/market.ts";
import type { Splits } from "../../src/features/private/splits.ts";
import { chanceOf, FEWEST, weekdayPatterns, WEEKDAYS } from "../../src/features/private/weekdays.ts";

/** Real NYSE sessions from Sep 30 to Dec 29 2026, so Thanksgiving and Christmas are skipped. */
const DATES: string[] = [];
for (let at = Date.parse("2026-09-30T12:00:00Z"); at <= Date.parse("2026-12-29T12:00:00Z"); at += 86_400_000) {
  const date = new Date(at).toISOString().slice(0, 10);
  const session = sessionOn(date);
  if (session && session !== "unavailable") DATES.push(date);
}
const NOW = Date.parse("2026-12-29T23:00:00Z"); // 6 p.m. ET, after the close.
const splits: Splits = { fetched_at: "2026-12-28T22:00:00Z", rows: [] };
const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay() - 1;

/** Closes whose change on each session is `move(date, index)` percent; the first close is 100. */
function days(move: (date: string, index: number) => number, dates = DATES): Day[] {
  let close = 100;
  return dates.map((session_date, index) => {
    if (index) close *= 1 + move(session_date, index) / 100;
    return { session_date, cutoff: `${session_date}T21:00:00Z`, closes: new Map([["AAA", close]]) };
  });
}

/** The same sequence every run. */
function random(seed: number) {
  return () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
}

function result(values: Day[], list: Splits | null | undefined = splits, now = NOW, symbol = "AAA") {
  const found = weekdayPatterns(symbol, values, list, now);
  assert.ok(!("reason" in found), "reason" in found ? found.reason : "");
  return found;
}

function reason(values: Day[], list: Splits | null | undefined = splits, now = NOW, symbol = "AAA") {
  const found = weekdayPatterns(symbol, values, list, now);
  assert.ok("reason" in found);
  return found.reason;
}

const total = (found: ReturnType<typeof result>) => found.days.reduce((sum, day) => sum + day.count, 0);

test("counts each weekday's changes, how many rose and their average", () => {
  const found = result(days((date) => [2, -1, 0, 1, -2][weekday(date)]));
  assert.deepEqual(found.days.map((day) => day.name), WEEKDAYS);
  assert.deepEqual(found.days.map((day) => day.average), [2, -1, 0, 1, -2]);
  assert.deepEqual(found.days.map((day) => day.rose === day.count), [true, false, false, true, false]);
  assert.equal(found.days[2].rose, 0); // Flat is not a rise.
  assert.equal(total(found), DATES.length - 1);
  assert.deepEqual([found.from, found.to], [DATES[1], DATES[DATES.length - 1]]);
});

test("a day that really differs is not put down to chance", () => {
  const noise = random(7);
  assert.ok(result(days((date) => (weekday(date) === 0 ? 3 : 0) + noise() - 0.5)).chance < 0.001);
});

test("ordinary noise is called chance about as often as it should be", () => {
  // Under no pattern at all, about 5 in 100 stocks may pass; far more would mean the warning is broken.
  const noise = random(11);
  let passed = 0;
  for (let stock = 0; stock < 2000; stock += 1) {
    if (result(days(() => (noise() - 0.5) * 4)).chance < 0.05) passed += 1;
  }
  assert.ok(passed > 40 && passed < 160, String(passed));
});

test("one huge day on one weekday is not a pattern", () => {
  const noise = random(3);
  const huge = DATES[DATES.findIndex((date) => weekday(date) === 1)];
  const found = result(days((date) => (date === huge ? 60 : noise() - 0.5)));
  assert.ok(found.days[1].average > 4);
  assert.ok(found.chance > 0.05, String(found.chance));
});

test("the chance figure matches the Kruskal-Wallis test", () => {
  // Rank sums 3, 7, 11, 15, 19 give H = 8.7272…, and p = e^(-H/2) (1 + H/2).
  const half = (12 / 110 * 382.5 - 33) / 2;
  assert.ok(Math.abs(chanceOf([[1, 2], [3, 4], [5, 6], [7, 8], [9, 10]]) - Math.exp(-half) * (1 + half)) < 1e-12);
  // Ties: ranks are shared and H is scaled up. Values 1,1 / 2,2 / 3,3 / 4,4 / 5,5 give H = 9.
  assert.ok(Math.abs(chanceOf([[1, 1], [2, 2], [3, 3], [4, 4], [5, 5]]) - Math.exp(-4.5) * 5.5) < 1e-12);
  // Order within a day and the size of the gaps do not matter, only the ranks.
  assert.equal(chanceOf([[2, 1], [4, 3], [60, 50], [800, 700], [9000, 900]]), chanceOf([[1, 2], [3, 4], [5, 6], [7, 8], [9, 10]]));
  assert.equal(chanceOf([[0, 0], [0, 0], [0, 0], [0, 0], [0, 0]]), 1);
  assert.equal(chanceOf([[1], [2], [3], [4], []]), 1);
  assert.equal(chanceOf([]), 1);
});

test("a price that never moves is chance, not an error", () => {
  const found = result(days(() => 0));
  assert.equal(found.chance, 1);
  assert.deepEqual(found.days.map((day) => [day.average, day.rose]), Array(5).fill([0, 0]));
});

test("needs enough of every weekday", () => {
  const few = (count: number) => DATES.slice(-1 - count * 5);
  // A holiday in the window leaves one weekday short, so find the shortest window that is enough.
  const enough = Array.from({ length: DATES.length }, (_, index) => DATES.slice(-index - 2))
    .find((dates) => !("reason" in weekdayPatterns("AAA", days(() => 1, dates), splits, NOW)))!;
  assert.equal(Math.min(...result(days(() => 1, enough)).days.map((day) => day.count)), FEWEST);
  assert.match(reason(days(() => 1, enough.slice(1))), /each weekday needs 8 daily changes, and one has 7/);
  assert.match(reason(days(() => 1, few(2))), /needs 8/);
  assert.match(reason([]), /one has 0/);
  assert.match(reason(days(() => 1), splits, NOW, "ZZZ"), /one has 0/);
});

test("a change never spans a session that is not stored or lacks this stock", () => {
  const all = total(result(days(() => 1)));
  const gap = DATES.indexOf("2026-11-04");
  assert.equal(total(result(days(() => 1).filter((_, index) => index !== gap))), all - 2);
  const missing = days(() => 1);
  missing[gap] = { ...missing[gap], closes: new Map() };
  assert.equal(total(result(missing)), all - 2);
});

test("holidays and weekends are not gaps", () => {
  const found = result(days((date) => (date === "2026-11-27" || date === "2026-11-30" ? 5 : 0)));
  // The Friday after Thanksgiving is compared with Wednesday, and Monday with that Friday.
  assert.equal(found.days[4].rose, 1);
  assert.equal(found.days[0].rose, 1);
  assert.equal(total(found), DATES.length - 1);
});

test("a session still open or cut short is left out", () => {
  const all = total(result(days(() => 1)));
  assert.equal(total(result(days(() => 1), splits, Date.parse("2026-12-29T20:58:00Z"))), all - 1);
  const short = days(() => 1);
  short[short.length - 1] = { ...short[short.length - 1], cutoff: "2026-12-29T18:00:00Z" };
  assert.equal(total(result(short)), all - 1);
});

test("a split is not read as a huge drop", () => {
  const halved = days(() => 0).map((day) =>
    day.session_date >= "2026-11-02" ? { ...day, closes: new Map([["AAA", 50]]) } : day);
  const list: Splits = { ...splits, rows: [{ symbol: "AAA", ex_date: "2026-11-02", old_rate: 1, new_rate: 2 }] };
  assert.deepEqual(result(halved, list).days.map((day) => day.average), [0, 0, 0, 0, 0]);
  assert.ok(result(halved).days[0].average < -3); // Without the split in the list, it would.
});

test("days from before the split list reaches are not used", () => {
  const late: Splits = { fetched_at: "2027-01-28T22:00:00Z", rows: [] };
  const now = Date.parse("2027-01-29T22:00:00Z");
  const found = result(days(() => 1), late, now);
  assert.equal(found.from, "2026-11-03"); // Kept from Oct 30, so Nov 2 is the first stored day and has no change.
});

test("says why when the split list can't be trusted", () => {
  assert.match(reason(days(() => 1), null), /split list isn’t available/);
  assert.ok("reason" in weekdayPatterns("AAA", days(() => 1), undefined, NOW));
  assert.match(reason(days(() => 1), { fetched_at: "2026-12-01T12:00:00Z", rows: [] }), /out of date/);
});
