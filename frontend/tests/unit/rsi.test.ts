import assert from "node:assert/strict";
import test from "node:test";
import type { Day } from "../../src/features/private/backtest.ts";
import { rsi, rsiBySymbol, rsiText, unbrokenDays } from "../../src/features/private/rsi.ts";
import type { ScreenerRow } from "../../src/features/screener/browse.ts";

// The 14-day example StockCharts ChartSchool publishes (QQQQ, Dec 2009 to Feb 2010).
const CLOSES = [
  44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28,
  46.00, 46.03, 46.41, 46.22, 45.64, 46.21, 46.25, 45.71, 46.45, 45.78, 45.35, 44.03, 44.18, 44.22, 44.57,
  43.42, 42.66, 43.13,
];
const PUBLISHED = [
  70.53, 66.32, 66.55, 69.41, 66.36, 57.97, 62.93, 63.26, 56.06, 62.38, 54.71, 50.42, 39.99, 41.46, 41.87,
  45.46, 37.30, 33.08, 37.77,
];

// The published closes are rounded to cents, its values are not, so they agree to within 0.1.
test("matches every value of the published worked example", () => {
  PUBLISHED.forEach((value, index) => {
    const got = rsi(CLOSES.slice(0, 15 + index))!;
    assert.ok(Math.abs(got - value) < 0.1, `${index}: ${got} vs ${value}`);
  });
});

test("needs 15 prices", () => {
  assert.equal(rsi([]), null);
  assert.equal(rsi(CLOSES.slice(0, 14)), null);
  assert.notEqual(rsi(CLOSES.slice(0, 15)), null);
});

test("only rises is 100, only falls is 0, no movement is 50", () => {
  const up = Array.from({ length: 20 }, (_, index) => 10 + index);
  assert.equal(rsi(up), 100);
  assert.equal(rsi([...up].reverse()), 0);
  assert.equal(rsi(up.map(() => 10)), 50);
});

test("labels the number as shown, so 70 and 30 are neither", () => {
  assert.equal(rsiText(70.4), "70");
  assert.equal(rsiText(70.5), "71 overbought");
  assert.equal(rsiText(29.5), "30");
  assert.equal(rsiText(29.4), "29 oversold");
});

const date = (index: number) => new Date(Date.UTC(2026, 0, 1 + index)).toISOString().slice(0, 10);
const days = (closes: (number | undefined)[]): Day[] => closes.map((close, index) => ({
  session_date: date(index), cutoff: `${date(index)}T21:00:00Z`,
  closes: new Map(close === undefined ? [] : [["SYN", close]]),
}));
const row = (price: number | null, more: Partial<ScreenerRow> = {}) =>
  ({ symbol: "SYN", price, ...more }) as ScreenerRow;
const SESSION = date(32);
const earlier = days(CLOSES.slice(0, -1));
const expected = rsi(CLOSES);

test("takes the price on screen as today's, never the stored close of the same day", () => {
  const stored = days([...CLOSES.slice(0, -1), 999]);
  assert.equal(rsiBySymbol(stored, [row(43.13)], SESSION, []).get("SYN"), expected);
});

test("restates prices from before a split, forward, reverse and repeated", () => {
  const split = (ex: number, old_rate: number, new_rate: number) => ({ symbol: "SYN", ex_date: date(ex), old_rate, new_rate });
  for (const splits of [[split(10, 1, 4)], [split(10, 10, 1)], [split(5, 1, 2), split(20, 1, 3)], [split(32, 1, 2)]]) {
    // Stored as traded: each price is in the shares of its own day.
    const raw = CLOSES.slice(0, -1).map((close, index) => splits.reduce(
      (value, item) => item.ex_date > date(index) ? (value * item.new_rate) / item.old_rate : value, close));
    const value = rsiBySymbol(days(raw), [row(43.13)], SESSION, splits).get("SYN")!;
    assert.ok(Math.abs(value - expected!) < 1e-9, JSON.stringify(splits));
  }
});

test("ignores a split still to come and another stock's split", () => {
  const splits = [
    { symbol: "SYN", ex_date: date(40), old_rate: 1, new_rate: 2 },
    { symbol: "OTHER", ex_date: date(10), old_rate: 1, new_rate: 2 },
  ];
  assert.equal(rsiBySymbol(earlier, [row(43.13)], SESSION, splits).get("SYN"), expected);
});

test("gives no value without a current price or enough saved days", () => {
  assert.equal(rsiBySymbol(earlier, [row(null)], SESSION, []).size, 0);
  assert.equal(rsiBySymbol(earlier, [row(43.13, { older_bar: true })], SESSION, []).size, 0);
  assert.equal(rsiBySymbol(days(CLOSES.slice(0, 13)), [row(43.13)], date(13), []).size, 0);
  assert.equal(rsiBySymbol(days(CLOSES.slice(0, 14)), [row(43.13)], date(14), []).size, 1);
});

test("a stored day without the price starts the run again", () => {
  const stored = (gap: number) => Array.from({ length: 20 }, (_, at) => ({
    session_date: `2026-11-${String(at + 1).padStart(2, "0")}`, cutoff: "2026-11-01T21:00:00Z",
    closes: new Map<string, number>(at === gap ? [] : [["A", 100 + at]]),
  }));
  const rows = [{ symbol: "A", price: 130, older_bar: false }] as ScreenerRow[];
  // Fourteen stored prices after the gap, plus today's, make exactly fifteen.
  assert.equal(rsiBySymbol(stored(5), rows, "2026-11-21", []).get("A"), 100);
  assert.equal(rsiBySymbol(stored(6), rows, "2026-11-21", []).has("A"), false);
});

test("a trading session missing from the saved days starts the run again", () => {
  // Weekdays of June 2026 (June 19 is a market holiday), ending the day before July 1.
  const sessions = Array.from({ length: 30 }, (_, at) => new Date(Date.UTC(2026, 5, 1 + at)))
    .filter((when) => when.getUTCDay() % 6 !== 0 && when.getUTCDate() !== 19)
    .map((when) => when.toISOString().slice(0, 10));
  const stored = (dates: string[]): Day[] => dates.map((session_date, at) => ({
    session_date, cutoff: `${session_date}T21:00:00Z`, closes: new Map([["SYN", 100 + at]]),
  }));
  const rows = [row(200)];
  const value = (dates: string[]) => rsiBySymbol(stored(dates), rows, "2026-07-01", []).get("SYN");
  assert.equal(value(sessions), 100);
  // A session missed in the last fourteen leaves too short a run, and so does a missing newest day.
  assert.equal(value(sessions.filter((date) => date !== "2026-06-22")), undefined);
  assert.equal(value(sessions.slice(0, -1)), undefined);
  assert.equal(unbrokenDays(stored(sessions.filter((date) => date !== "2026-06-22")), "2026-07-01").length, 6);
});
