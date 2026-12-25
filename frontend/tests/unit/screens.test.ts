import assert from "node:assert/strict";
import test from "node:test";
import { readBaselines } from "../../src/features/private/changes.ts";
import { runScreen, STARTER_SCREENS } from "../../src/features/private/screens.ts";

const snapshot = { session_date: "2026-12-11" } as Parameters<typeof runScreen>[3];
const row = (symbol: string, price: number | null, market_cap: number | null = null, pe_ratio: number | null = null) =>
  ({ symbol, name: symbol, sector: "x", price, market_cap, pe_ratio });
const rows = [
  row("CHEAP", 11, 60e9, 10), row("EDGE", 10.3, 200e9, 15), row("DEAR", 12, 500e9, 40),
  row("FELL", 9.9, 300e9, -5), row("FLAT", 10, 300e9, 0), row("NOPX", null, 900e9, 8),
];
const baselines = readBaselines([{
  screen: "movers", session_date: "2026-12-11", cutoff: "2026-12-11T14:35:00Z",
  rows: rows.map(({ symbol }) => ({ symbol, close: 10 })),
}]);
const run = (id: string, views = baselines, fundamentals = true, loaded = rows) => {
  const result = runScreen(STARTER_SCREENS.find((screen) => screen.id === id)!, loaded, (views as unknown) === "loading" ? undefined : views, snapshot, fundamentals);
  return "reason" in result ? result.reason : result.matches.map(({ symbol }) => symbol);
};

test("each screen lists what its rule says, in its order, including the edges", () => {
  assert.deepEqual(run("cheap-rising"), ["CHEAP", "EDGE"]);
  assert.deepEqual(run("big-down"), ["FELL"]); // Exactly 1% down counts.
  assert.deepEqual(run("big-up"), ["DEAR", "CHEAP", "EDGE"]); // Exactly 3% up counts.
  assert.deepEqual(run("cheap-large"), ["NOPX", "CHEAP", "EDGE"]); // Needs no change, so no price is fine.
});

test("ranks dividend payers by yield and leaves out zero and unavailable yields", () => {
  const paying = [["LOW", 1.2], ["NONE", 0], ["HIGH", 9], ["UNKNOWN", null], ["MID", 6]] as const;
  const loaded = paying.map(([symbol, dividend_yield]) => ({ ...row(symbol, 10), dividend_yield }));
  assert.deepEqual(run("dividends", baselines, true, loaded), ["HIGH", "MID", "LOW"]);
  assert.match(run("dividends") as string, /yields are not available/); // No yield on any row.
  assert.match(run("dividends", baselines, false, loaded) as string, /not available/);
});

test("says why instead of showing an empty list when it cannot check", () => {
  assert.match(run("big-up", "loading" as never) as string, /Loading/);
  assert.match(run("big-up", null) as string, /unavailable/);
  assert.match(run("big-up", {}) as string, /no comparison prices/);
  assert.match(run("cheap-large", baselines, false) as string, /not available/);
  assert.deepEqual(run("big-up", baselines, false), ["DEAR", "CHEAP", "EDGE"]);
});
