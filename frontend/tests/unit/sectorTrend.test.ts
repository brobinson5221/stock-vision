import assert from "node:assert/strict";
import test from "node:test";
import type { Day } from "../../src/features/private/backtest.ts";
import { previousSession, sessionOn } from "../../src/features/private/market.ts";
import { sectorTrends } from "../../src/features/private/sectorTrend.ts";
import type { Splits } from "../../src/features/private/splits.ts";

const row = (symbol: string, sector = "Tech") =>
  ({ symbol, name: symbol, sector, price: 1, market_cap: null, pe_ratio: null });
const closeOf = (date: string) => {
  const session = sessionOn(date);
  assert.ok(session && session !== "unavailable", date);
  return session.close;
};
const day = (session_date: string, closes: Record<string, number>, early = 0): Day => ({
  session_date, cutoff: new Date(closeOf(session_date) - early).toISOString(), closes: new Map(Object.entries(closes)),
});
/** The session `count` before `date`. */
const back = (date: string, count: number): string =>
  count === 0 ? date : back(previousSession(date)!.date, count - 1);

// Thursday 28 January 2027.
const END = "2027-01-28";
const MIDDLE = back(END, 10);
const START = back(END, 20);
const days = (start: Record<string, number>, middle: Record<string, number>, end: Record<string, number>) =>
  [day(START, start), day(MIDDLE, middle), day(END, end)];
const splits = (...rows: [string, string, number, number][]): Splits => ({
  fetched_at: "2027-01-28T22:00:00Z",
  rows: rows.map(([symbol, ex_date, old_rate, new_rate]) => ({ symbol, ex_date, old_rate, new_rate })),
});
const NONE = splits();
const NOW = Date.parse("2027-01-28T23:00:00Z");
type Args = [Parameters<typeof sectorTrends>[0], Parameters<typeof sectorTrends>[1], string, Splits | null | undefined];
const found = (...args: Args) => {
  const result = sectorTrends(...args, NOW);
  assert.ok("sectors" in result, "reason" in result ? result.reason : "");
  return result;
};
const reason = (...args: Args) => {
  const result = sectorTrends(...args, NOW);
  assert.ok("reason" in result);
  return result.reason;
};
const close = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual}`);

test("counts holidays when stepping back ten and twenty sessions", () => {
  // 18 January 2027 and 1 January 2027 are holidays.
  assert.deepEqual([START, MIDDLE], ["2026-12-29", "2027-01-13"]);
});

test("compares the latest ten sessions with the ten before, largest difference first", () => {
  const result = found(
    [row("A"), row("B", "Energy"), row("C", "Utilities")],
    days({ A: 100, B: 100, C: 100 }, { A: 110, B: 90, C: 101 }, { A: 110, B: 99, C: 102.01 }),
    END, NONE,
  );
  assert.deepEqual([result.start, result.middle, result.end], [START, MIDDLE, END]);
  assert.deepEqual(result.sectors.map(({ sector, difference }) => [sector, difference]),
    [["Energy", 20], ["Utilities", 0], ["Tech", -10]]);
  close(result.sectors[0].earlier, -0.1);
  close(result.sectors[0].latest, 0.1);
});

test("takes the median stock, not the average", () => {
  const result = found([row("A"), row("B"), row("C")], days(
    { A: 10, B: 10, C: 10 }, { A: 10, B: 10, C: 10 }, { A: 10.1, B: 10.2, C: 30 },
  ), END, NONE);
  close(result.sectors[0].latest, 0.02);
});

for (const [name, ex, earlier, latest] of [
  // The stored prices are what was traded that day: 100 before a 4-for-1 split, 25 from its ex-date.
  ["inside the earlier span", back(END, 15), 0, 0],
  ["on the middle day", MIDDLE, 0, 0],
  ["the session after the middle day", back(END, 9), 0, 0],
  ["on the end day", END, 0, 0],
] as const) {
  test(`restates a split ${name}`, () => {
    const price = (date: string) => (date >= ex ? 25 : 100);
    const result = found([row("A")],
      days({ A: price(START) }, { A: price(MIDDLE) }, { A: price(END) }), END, splits(["A", ex, 1, 4]));
    close(result.sectors[0].earlier, earlier);
    close(result.sectors[0].latest, latest);
  });
}

test("ignores a split on the start day, one still due, and another stock's", () => {
  const result = found([row("A")], days({ A: 100 }, { A: 100 }, { A: 100 }), END,
    splits(["A", START, 1, 4], ["A", "2027-02-01", 1, 4], ["B", MIDDLE, 1, 4]));
  close(result.sectors[0].earlier, 0);
  close(result.sectors[0].latest, 0);
});

test("restates a reverse split, and two splits together", () => {
  const reverse = found([row("A")], days({ A: 2 }, { A: 20 }, { A: 20 }), END, splits(["A", MIDDLE, 10, 1]));
  close(reverse.sectors[0].earlier, 0);
  const twice = found([row("A")], days({ A: 100 }, { A: 25 }, { A: 25 }), END,
    splits(["A", back(END, 15), 1, 2], ["A", back(END, 12), 1, 2]));
  close(twice.sectors[0].earlier, 0);
});

test("ranks nothing without a current split list that covers the weeks", () => {
  const stored = days({ A: 100 }, { A: 25 }, { A: 25 });
  assert.match(reason([row("A")], stored, END, undefined), /current stock split list/);
  assert.match(reason([row("A")], stored, END, null), /current stock split list/);
  assert.match(reason([row("A")], stored, END, { fetched_at: "2027-01-20T22:00:00Z", rows: [] }), /current stock split list/);
  // A list fetched months after these weeks no longer reaches them.
  const late = sectorTrends([row("A")], stored, END, { fetched_at: "2027-05-01T22:00:00Z", rows: [] },
    Date.parse("2027-05-01T23:00:00Z"));
  assert.ok("reason" in late && /does not reach back/.test(late.reason));
});

test("counts a stock only with all three prices, and needs half of a sector", () => {
  const rows = [row("A"), row("B"), row("C"), row("D", "Energy"), row("E", "Energy"), row("F", "Energy")];
  const all = { A: 10, B: 10, C: 10, D: 10, E: 10, F: 10 };
  // B lacks a middle price, so it must not move the earlier median on its own. E and F lack the end.
  const result = found(rows, days(all, { A: 11, C: 11, D: 11, E: 11, F: 11 }, { A: 11, B: 50, C: 11, D: 11 }),
    END, NONE);
  assert.deepEqual(result.sectors.map(({ sector }) => sector), ["Tech"]);
  close(result.sectors[0].earlier, 0.1);
  close(result.sectors[0].latest, 0);
  assert.ok(result.market);
});

test("leaves unclassified stocks out of the sectors but in the market", () => {
  const result = found([row("A"), row("B", "Unclassified")],
    days({ A: 10, B: 10 }, { A: 10, B: 10 }, { A: 10, B: 12 }), END, NONE);
  assert.deepEqual(result.sectors.map(({ sector }) => sector), ["Tech"]);
  close(result.market!.latest, 0.1);
});

test("says so when too few stocks have the prices", () => {
  assert.match(reason([row("A")], days({}, {}, {}), END, NONE), /Too few stocks/);
});

test("ends on the session before while the shown one is unfinished", () => {
  const shown = "2027-01-29";
  const stored = [...days({ A: 1 }, { A: 1 }, { A: 2 }), day(shown, { A: 9 }, 3_600_000)];
  assert.equal(found([row("A")], stored, shown, NONE).end, END);
  // The same when the shown session has not been stored at all.
  assert.equal(found([row("A")], days({ A: 1 }, { A: 1 }, { A: 2 }), shown, NONE).end, END);
});

test("accepts a sweep five minutes before the close, and an early close", () => {
  const stored = days({ A: 1 }, { A: 1 }, { A: 2 });
  stored[2] = day(END, { A: 2 }, 5 * 60_000);
  assert.equal(found([row("A")], stored, END, NONE).end, END);
  // 26 November 2027 closes at 1 PM Eastern.
  const end = "2027-11-26";
  const early = [day(back(end, 20), { A: 1 }), day(back(end, 10), { A: 1 }), day(end, { A: 1 })];
  assert.equal(found([row("A")], early, end, NONE).end, end);
});

test("names a day that is missing or stopped early", () => {
  const stopped = days({ A: 1 }, { A: 1 }, { A: 1 });
  stopped[1] = day(MIDDLE, { A: 1 }, 6 * 60_000);
  assert.match(reason([row("A")], stopped, END, NONE), /isn't stored for .*Jan 13, 2027/);
  const gap = [day(back(END, 21), { A: 1 }), day(MIDDLE, { A: 1 }), day(END, { A: 1 })];
  assert.match(reason([row("A")], gap, END, NONE), /isn't stored for .*Dec 29, 2026/);
});

test("says how far back it needs while history is short", () => {
  const short = reason([row("A")], [day(back(END, 19), { A: 1 }), day(END, { A: 1 })], END, NONE);
  assert.match(short, /Not enough history yet/);
  assert.match(short, /needs prices from .*Dec 29, 2026\. Stored prices start .*Dec 30, 2026/);
  assert.match(reason([row("A")], [], END, NONE), /No daily prices/);
});

test("says so outside the market calendar", () => {
  assert.match(reason([row("A")], [day(END, { A: 1 })], "2035-01-10", NONE), /calendar unavailable/);
});
