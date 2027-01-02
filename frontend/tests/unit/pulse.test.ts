import assert from "node:assert/strict";
import test from "node:test";
import { readBaselines } from "../../src/features/private/changes.ts";
import { readHistory } from "../../src/features/private/history.ts";
import { marketPulse } from "../../src/features/private/pulse.ts";

// Thursday December 10, 2026 closes at 21:00 UTC.
const CLOSE = "2026-12-10T20:55:00Z";
const snapshot = { session_date: "2026-12-11" } as Parameters<typeof marketPulse>[2];
const row = (symbol: string, price: number | null, older_bar = false) =>
  ({ symbol, name: symbol, sector: "Energy", price, older_bar, market_cap: null, pe_ratio: null });
const baselines = readBaselines([{
  screen: "close", session_date: "2026-12-10", cutoff: CLOSE,
  rows: ["UP", "DOWN", "FLAT", "OLD", "NONE"].map((symbol) => ({ symbol, close: 100, bar_end: CLOSE })),
}]);
const lines = (today: Record<string, number[]>, session_date = "2026-12-11") => readHistory(
  Object.entries(today).map(([symbol, values]) => ({ symbol, session_date, today: values, week: [], week_days: [] })));
const rows = [row("UP", 101), row("DOWN", 99), row("FLAT", 100), row("OLD", 50, true), row("NONE", null), row("NEW", 7)];

test("counts up, down, unchanged and not compared", () => {
  const pulse = marketPulse(rows, baselines, snapshot, undefined)!;
  assert.deepEqual([pulse.up, pulse.down, pulse.flat, pulse.missing], [1, 1, 1, 3]);
  assert.equal(pulse.day, null);
});

test("sorts moves into bands that add up to the headline counts", () => {
  // Each pair sits on or just inside a band edge, against a last close of 100.
  const prices = [103, 102.99, 102, 101, 100.99, 100, 99.01, 99, 98, 97, 60];
  const symbols = prices.map((_, at) => `S${at}`);
  const closes = readBaselines([{
    screen: "close", session_date: "2026-12-10", cutoff: CLOSE,
    rows: symbols.map((symbol) => ({ symbol, close: 100, bar_end: CLOSE })),
  }]);
  const pulse = marketPulse(symbols.map((symbol, at) => row(symbol, prices[at])), closes, snapshot, undefined)!;
  assert.deepEqual(pulse.sizes.map(({ count }) => count), [1, 2, 1, 1, 1, 1, 1, 1, 2]);
  assert.equal(pulse.sizes[0].label, "Up 3% or more");
  assert.equal(pulse.sizes.at(-1)!.label, "Down 3% or more");
  assert.deepEqual([pulse.up, pulse.flat, pulse.down], [5, 1, 5]);
});

test("draws the day from stocks priced at every collection only", () => {
  const history = lines({ UP: [99, 101], DOWN: [101, 99], FLAT: [101, 100], OLD: [50] });
  const pulse = marketPulse(rows.slice(0, 5), baselines, snapshot, history)!;
  assert.deepEqual(pulse.day, { stocks: 3, up: [2, 1], down: [1, 1] });
});

test("draws no line from another session or from under half the stocks", () => {
  assert.equal(marketPulse(rows, baselines, snapshot, lines({ UP: [99, 101] }, "2026-12-10"))!.day, null);
  assert.equal(marketPulse(rows, baselines, snapshot, lines({ UP: [99, 101] }))!.day, null);
});

test("shows nothing without the previous session's close", () => {
  assert.equal(marketPulse(rows, null, snapshot, undefined), undefined);
});

test("counts the S&P 500 only: a stock with no sector row is an extra one", () => {
  const extra = (symbol: string, price: number | null) => ({ ...row(symbol, price), sector: "Unclassified" });
  const alone = marketPulse(rows, baselines, snapshot, undefined)!;
  const withExtras = marketPulse([...rows, extra("UP", 500), extra("NONE", null)], baselines, snapshot, undefined)!;
  assert.deepEqual(withExtras, alone);
});

test("counts every stock while no sectors are loaded", () => {
  const unclassified = rows.map((one) => ({ ...one, sector: "Unclassified" }));
  const pulse = marketPulse(unclassified, baselines, snapshot, undefined)!;
  assert.deepEqual([pulse.up, pulse.down, pulse.flat, pulse.missing], [1, 1, 1, 3]);
});
