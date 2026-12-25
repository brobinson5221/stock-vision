import assert from "node:assert/strict";
import { test } from "node:test";
import { backtest, readDailyCloses } from "../../src/features/private/backtest.ts";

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
