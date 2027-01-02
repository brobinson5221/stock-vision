import assert from "node:assert/strict";
import { test } from "node:test";
import { backtest, readDailyCloses, usableSplits, verdict } from "../../src/features/private/backtest.ts";

const row = (symbol: string, sector = "Tech") =>
  ({ symbol, name: symbol, sector, price: 1, market_cap: null, pe_ratio: null });
const rows = [row("AAA"), row("BBB"), row("CCC", "Energy")];
// 2026-12-09 to 2026-12-11 are Wednesday to Friday.
const days = readDailyCloses([
  { session_date: "2026-12-11", cutoff: "2026-12-11T21:00:00Z", closes: { AAA: 121, BBB: 45, CCC: 10 } },
  { session_date: "2026-12-09", cutoff: "2026-12-09T21:00:00Z", closes: { AAA: 100, BBB: 50, CCC: 10 } },
  { session_date: "2026-12-10", cutoff: "2026-12-10T21:00:00Z", closes: { AAA: 110, BBB: 40, CCC: 10 } },
])!;
const saved = { name: "cheap", q: "", sector: "", ranges: { max_price: "105" }, sortBy: "symbol" as const, sortDir: "asc" as const };

test("sorts sessions and refuses unexpected rows", () => {
  assert.equal(days[0].session_date, "2026-12-09");
  assert.equal(readDailyCloses([{ session_date: "2026-12-09", cutoff: "x", closes: {} }]), null);
});

test("picks movers by that day's change only and follows them to the latest price", () => {
  const up = backtest("gainers", rows, days, 1);
  assert.ok(!("reason" in up));
  assert.deepEqual(up.picks.map((pick) => pick.symbol), ["AAA"]);
  assert.equal(up.sessions, 1);
  assert.equal(up.average.toFixed(4), "0.1000");
  assert.equal(up.market.toFixed(4), ((0.1 + 0.125 + 0) / 3).toFixed(4));
  const down = backtest("losers", rows, days, 1);
  assert.ok(!("reason" in down));
  assert.deepEqual(down.picks.map((pick) => pick.symbol), ["BBB"]);
});

test("applies a saved filter to the price of the picked day", () => {
  const result = backtest(saved, rows, days, 0);
  assert.ok(!("reason" in result));
  assert.deepEqual(result.picks.map((pick) => pick.symbol), ["AAA", "CCC", "BBB"]);
  assert.equal(result.sessions, 2);
});

test("says why a screen cannot be tested", () => {
  assert.ok("reason" in backtest("gainers", rows, days, 0));
  assert.ok("reason" in backtest("gainers", rows, [days[0], days[2]], 1));
  assert.ok("reason" in backtest(saved, rows, days, 2));
  assert.ok("reason" in backtest({ ...saved, ranges: { min_pe_ratio: "1" } }, rows, days, 0));
  assert.ok("reason" in backtest({ ...saved, sector: "None" }, rows, days, 0));
});

const split = (symbol: string, ex_date: string, old_rate = 1, new_rate = 4) =>
  ({ fetched_at: "2026-12-11T22:00:00Z", rows: [{ symbol, ex_date, old_rate, new_rate }] });
const splitDays = (aaa: [number, number, number]) => readDailyCloses(["09", "10", "11"].map((date, index) =>
  ({ session_date: `2026-12-${date}`, cutoff: `2026-12-${date}T21:00:00Z`, closes: { AAA: aaa[index], BBB: 50, CCC: 10 } })))!;

test("restates a price from before a split, and only then", () => {
  const halved = splitDays([400, 101, 102]);
  const raw = backtest(saved, rows, splitDays([100, 101, 102]), 0, split("AAA", "2026-12-09"));
  assert.ok(!("reason" in raw));
  // A split on the picked day is already in that day's price.
  assert.equal(raw.picks.find((pick) => pick.symbol === "AAA")!.change, 0.02);
  const result = backtest("gainers", rows, halved, 1, split("AAA", "2026-12-11"));
  // Without a split on the move, a fall to a quarter is no gain and the day has no gainers.
  assert.ok("reason" in result);
  const across = backtest({ ...saved, ranges: {} }, rows, halved, 0, split("AAA", "2026-12-10"));
  assert.ok(!("reason" in across));
  assert.deepEqual(across.picks[0], { symbol: "AAA", then: 100, latest: 102, change: 0.02 });
  assert.equal(across.market.toFixed(4), (0.02 / 3).toFixed(4));
});

test("filters on the price the picked day showed, not the restated one", () => {
  const result = backtest(saved, rows, splitDays([400, 101, 102]), 0, split("AAA", "2026-12-10"));
  assert.ok(!("reason" in result));
  assert.deepEqual(result.picks.map((pick) => pick.symbol).sort(), ["BBB", "CCC"]);
});

test("a split doesn't make a mover", () => {
  const split4 = split("AAA", "2026-12-10");
  const halved = splitDays([400, 101, 101]);
  const up = backtest("gainers", rows, halved, 1, split4);
  assert.ok(!("reason" in up));
  assert.deepEqual(up.picks.map((pick) => pick.symbol), ["AAA"]);
  assert.ok("reason" in backtest("losers", rows, halved, 1, split4));
  // Exactly flat after restating is neither.
  assert.ok("reason" in backtest("gainers", rows, splitDays([400, 100, 100]), 1, split4));
  assert.ok("reason" in backtest("losers", rows, splitDays([400, 100, 100]), 1, split4));
});

test("trusts only a current split list that reaches back far enough", () => {
  const list = split("AAA", "2026-12-10");
  const now = Date.parse("2026-12-12T12:00:00Z");
  assert.equal(usableSplits(list, "2026-12-09", now), list);
  assert.equal(usableSplits(undefined, "2026-12-09", now), undefined);
  assert.equal(usableSplits(null, "2026-12-09", now), undefined);
  assert.equal(usableSplits(list, "2026-12-09", Date.parse("2026-12-20T12:00:00Z")), undefined);
  // Fetched 2026-12-11: covers from 91 days earlier.
  assert.equal(usableSplits(list, "2026-09-11", now), list);
  assert.equal(usableSplits(list, "2026-09-10", now), undefined);
});

test("names the screen that did better over the same sessions, or says why it can't", () => {
  const up = backtest("gainers", rows, days, 1);
  const down = backtest("losers", rows, days, 1);
  const names = ["Up", "Down"] as const;
  const more = "over the same 1 session. A few sessions prove little.";
  assert.equal(verdict(up, down, names, true), `“Down” did better: +12.50% against +10.00% on average, ${more}`);
  assert.equal(verdict(down, up, ["Down", "Up"], true), `“Down” did better: +12.50% against +10.00% on average, ${more}`);
  assert.equal(verdict(up, up, names, true), `Both averaged +10.00% ${more}`);
  assert.match(verdict(up, down, names, false), /splits couldn’t be checked/);
  const none = backtest({ ...saved, sector: "None" }, rows, days, 1);
  assert.match(verdict(up, none, names, true), /No comparison/);
  assert.match(verdict(none, up, names, true), /No comparison/);
});
