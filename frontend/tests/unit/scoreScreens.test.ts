import assert from "node:assert/strict";
import { test } from "node:test";
import { readDailyCloses } from "../../src/features/private/backtest.ts";
import { screenScores, type Scores } from "../../src/features/private/scoreScreens.ts";

const row = (symbol: string, sector = "Tech") => ({
  symbol, name: `${symbol} Inc.`, sector, price: 999, market_cap: 5e9, pe_ratio: 12, dividend_yield: 2,
});
const rows = [row("AAA"), row("BBB"), row("CCC", "Energy")] as never;
const day = (session_date: string, AAA: number, BBB = 50, CCC = 10) =>
  ({ session_date, cutoff: `${session_date}T21:00:00Z`, closes: { AAA, BBB, CCC } });
const month = (...extra: ReturnType<typeof day>[]) =>
  readDailyCloses([day("2026-11-11", 100), day("2026-12-11", 120, 40, 11), ...extra])!;
const filter = (name: string, extra: object = {}) =>
  ({ name, q: "", sector: "", ranges: {}, sortBy: "symbol" as const, sortDir: "asc" as const, ...extra });
const splits = (rows: { symbol: string; ex_date: string; old_rate: number; new_rate: number }[] = []) =>
  ({ fetched_at: "2026-12-11T22:00:00Z", rows });
const now = Date.parse("2026-12-12T12:00:00Z");
const ok = (result: Scores) => {
  assert.ok(!("reason" in result), "reason" in result ? result.reason : "");
  return result;
};
const close = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);
const first = (result: Scores) => {
  const [score] = ok(result).scores;
  assert.ok(!("reason" in score), "reason" in score ? score.reason : "");
  return score;
};

test("scores each filter on that day's prices, not today's", () => {
  // Today's price (999) would match nothing; only AAA cost 100 or more a month ago.
  const result = screenScores(
    [filter("dear", { ranges: { min_price: "100" } }), filter("energy", { sector: "Energy" })],
    rows, month(), splits(), now);
  assert.equal(ok(result).month, true);
  assert.equal(ok(result).sessions, 1);
  assert.deepEqual(ok(result).scores.map((score) => score.name), ["dear", "energy"]);
  assert.equal(first(result).picks, 1);
  close(first(result).average, 0.2);
  assert.equal(first(result).rose, 1);
  close(ok(result).market!, (0.2 - 0.2 + 0.1) / 3);
});

test("starts at the first session within 30 days, and says when that is not a month", () => {
  const filters = [filter("all")];
  const dated = (dates: string[]) => readDailyCloses(dates.map((date) => day(date, 100)))!;
  const from = (dates: string[]) => {
    const result = ok(screenScores(filters, rows, dated(dates), splits(), now));
    return [result.from.session_date, result.month, result.sessions];
  };
  // 30 days before December 11 is November 11.
  assert.deepEqual(from(["2026-11-10", "2026-11-11", "2026-11-12", "2026-12-11"]), ["2026-11-11", true, 2]);
  assert.deepEqual(from(["2026-11-10", "2026-11-16", "2026-12-11"]), ["2026-11-16", false, 1]);
  assert.deepEqual(from(["2026-11-15", "2026-12-11"]), ["2026-11-15", true, 1]);
  assert.deepEqual(from(["2026-12-07", "2026-12-11"]), ["2026-12-07", false, 1]);
});

test("needs an earlier session inside the month", () => {
  const one = readDailyCloses([day("2026-12-11", 100)])!;
  const gap = readDailyCloses([day("2026-09-11", 100), day("2026-12-11", 120)])!;
  for (const days of [[], one]) {
    assert.match((screenScores([filter("all")], rows, days, splits(), now) as { reason: string }).reason, /two stored/);
  }
  assert.match((screenScores([filter("all")], rows, gap, splits(), now) as { reason: string }).reason, /past month/);
});

test("never scores a filter that needs values only known today", () => {
  const bounds = ["min_market_cap", "max_market_cap", "min_pe_ratio", "max_pe_ratio",
    "min_dividend_yield", "max_dividend_yield"];
  const result = ok(screenScores(
    [...bounds.map((bound) => filter(bound, { ranges: { [bound]: "1" } })), filter("fine")],
    rows, month(), splits(), now));
  for (const score of result.scores.slice(0, -1)) {
    assert.ok("reason" in score && /can’t be tested/.test(score.reason), score.name);
  }
  assert.ok(!("reason" in result.scores.at(-1)!));
});

test("never scores a filter by leaving out a setting it does not know", () => {
  const added = [{ sectors: ["Tech"] }, { min_volume: "5" }, { listed_after: "2026-01-01" }, { flags: { new: true } }];
  const result = ok(screenScores(added.map((extra, at) => filter(`new ${at}`, extra)), rows, month(), splits(), now));
  for (const score of result.scores) assert.ok("reason" in score && /setting/.test(score.reason), score.name);
  assert.equal(result.market, null);
  // An unused new setting changes nothing.
  assert.equal(first(screenScores(
    [filter("empty", { sectors: [], min_volume: "", flags: {}, industry: undefined })], rows, month(), splits(), now,
  )).picks, 3);
});

test("names why a filter has no result", () => {
  const result = ok(screenScores(
    [filter("none", { q: "zzz" }), filter("bad", { ranges: { min_price: "9", max_price: "1" } })],
    rows, month(), splits(), now));
  assert.deepEqual(result.scores.map((score) => "reason" in score && score.reason),
    ["No stocks matched that day.", "This filter has an invalid range."]);
});

test("restates a split, and scores nothing when splits cannot be checked", () => {
  const days = readDailyCloses([day("2026-11-11", 400), day("2026-12-11", 120)])!;
  const list = splits([{ symbol: "AAA", ex_date: "2026-12-01", old_rate: 1, new_rate: 4 }]);
  close(first(screenScores([filter("apple", { q: "AAA" })], rows, days, list, now)).average, 0.2);
  const old = { fetched_at: "2026-11-30T00:00:00Z", rows: [] };
  for (const unusable of [null, undefined, old]) {
    assert.match((screenScores([filter("all")], rows, days, unusable, now) as { reason: string }).reason, /splits/);
  }
});

test("counts matches with no latest price apart", () => {
  const days = readDailyCloses([
    day("2026-11-11", 100),
    { session_date: "2026-12-11", cutoff: "2026-12-11T21:00:00Z", closes: { AAA: 110 } },
  ])!;
  const score = first(screenScores([filter("all")], rows, days, splits(), now));
  assert.deepEqual([score.picks, score.missing], [1, 2]);
});
