import assert from "node:assert/strict";
import { test } from "node:test";
import type { Day } from "../../src/features/private/backtest.ts";
import { earlierDays, coversWindow, withPeak } from "../../src/features/private/peak.ts";
import type { Splits } from "../../src/features/private/splits.ts";
import { browseRows, type ScreenerRow } from "../../src/features/screener/browse.ts";

const SESSION = "2026-12-28";
const day = (session_date: string, closes: Record<string, number>): Day =>
  ({ session_date, cutoff: `${session_date}T21:00:00Z`, closes: new Map(Object.entries(closes)) });
const week = (...closes: number[]) => closes.map((close, index) => day(`2026-12-${18 + index}`, { AAA: close }));
const row = (price: number | null, symbol = "AAA"): ScreenerRow =>
  ({ symbol, name: symbol, sector: "S", price, market_cap: null, pe_ratio: null });
const splits = (...rows: [string, string, number, number][]): Splits => ({
  fetched_at: "2026-12-28T00:00:00Z",
  rows: rows.map(([symbol, ex_date, old_rate, new_rate]) => ({ symbol, ex_date, old_rate, new_rate })),
});
const below = (price: number | null, days: Day[], list = splits()) =>
  withPeak([row(price)], days, list, SESSION)[0].from_peak_pct;

test("measures from the highest earlier close, and never above zero", () => {
  const days = week(80, 100, 90, 70, 60);
  assert.equal(below(75, days), -25);
  assert.equal(below(100, days), 0);
  assert.equal(below(120, days), 0);
  assert.equal(below(null, days), null);
  assert.equal(below(75, []), null);
});

test("needs five saved closes of the stock itself", () => {
  assert.equal(below(75, week(100, 100, 100, 100)), null);
  const gap = [...week(100, 100, 100, 100), day("2026-12-23", { BBB: 500 })];
  assert.equal(below(75, gap), null);
  assert.equal(below(75, [...gap, day("2026-12-24", { AAA: 100 })]), -25);
});

test("leaves out the shown session, later ones, and anything over 90 days before it", () => {
  const edges = [day("2026-09-28", { AAA: 900 }), day("2026-09-29", { AAA: 200 }), day(SESSION, { AAA: 800 }),
    day("2026-12-29", { AAA: 700 })];
  assert.deepEqual(earlierDays(edges, SESSION).map((item) => item.session_date), ["2026-09-29"]);
  assert.equal(below(100, [...week(100, 100, 100, 100), ...edges]), -50);
});

test("restates closes from before a split, forward, reverse and repeated", () => {
  // 4-for-1 on the 21st: the closes before it are at four times today's share.
  const forward = [day("2026-12-18", { AAA: 400 }), ...["21", "22", "23", "24"].map((d) => day(`2026-12-${d}`, { AAA: 90 }))];
  assert.equal(below(90, forward), -77.5);
  assert.equal(below(90, forward, splits(["AAA", "2026-12-21", 1, 4])), -10);
  // 1-for-10: the old 5 is 50 now.
  assert.equal(below(40, week(5, 4, 4, 4, 4), splits(["AAA", SESSION, 10, 1])), -20);
  // Two splits multiply: 800 / 2 / 4.
  assert.equal(below(100, week(800, 800, 800, 800, 800),
    splits(["AAA", "2026-12-24", 1, 2], ["AAA", SESSION, 1, 4])), 0);
  // A close on the split day is already in new shares.
  assert.equal(below(100, week(100, 100, 100, 100, 100), splits(["AAA", "2026-12-18", 1, 4])), 0);
});

test("ignores another stock's split and one that has not happened", () => {
  const days = week(100, 100, 100, 100, 100);
  assert.equal(below(50, days, splits(["BBB", "2026-12-24", 1, 2])), -50);
  assert.equal(below(50, days, splits(["AAA", "2026-12-29", 1, 2])), -50);
});

test("sorts a stock without a figure last, both ways", () => {
  const rows = [{ ...row(1, "AAA"), from_peak_pct: null }, { ...row(1, "BBB"), from_peak_pct: -5 },
    { ...row(1, "CCC"), from_peak_pct: 0 }];
  const order = (sortDir: "asc" | "desc") => browseRows(rows,
    { q: "", sector: "", sortBy: "from_peak_pct", sortDir, limit: 10, offset: 0, ranges: {} }).items.map((r) => r.symbol);
  assert.deepEqual(order("asc"), ["BBB", "CCC", "AAA"]);
  assert.deepEqual(order("desc"), ["CCC", "BBB", "AAA"]);
});

test("calls the window covered only when the saved days reach its start", () => {
  const from = (first: string) => Array.from({ length: 58 }, (_, at) => ({
    session_date: new Date(Date.parse(first) + at * 86_400_000).toISOString().slice(0, 10),
    cutoff: `${first}T21:00:00Z`, closes: new Map<string, number>(),
  }));
  // 90 days before 2026-12-31 is 2026-10-02.
  assert.equal(coversWindow(from("2026-10-07"), "2026-12-31"), true);
  assert.equal(coversWindow(from("2026-10-08"), "2026-12-31"), false);
  assert.equal(coversWindow(from("2026-10-02").slice(1), "2026-12-31"), false);
});

test("leaves out days older than the split list covers", () => {
  // A list fetched on the 28th covers from 2026-09-28; one fetched after a stale price covers less.
  const late = { ...splits(), fetched_at: "2027-03-21T00:00:00Z" };
  const days = [day("2026-12-19", { AAA: 900 }), ...week(100, 100, 100, 100, 100).map((item, at) => day(`2026-12-2${at}`, Object.fromEntries(item.closes)))];
  assert.deepEqual(earlierDays(days, SESSION, late).map((item) => item.session_date),
    ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"]);
  assert.equal(below(100, days, late), 0);
  assert.equal(below(100, days), -88.8889);
});
