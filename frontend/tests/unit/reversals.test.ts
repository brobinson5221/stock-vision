import assert from "node:assert/strict";
import test from "node:test";
import { findReversals } from "../../src/features/private/reversals.ts";

const snapshot = { session_date: "2026-12-11", cutoff: "2026-12-11T18:00:00Z" } as never;
const row = (symbol: string, price: number) =>
  ({ symbol, name: symbol, sector: "X", price, market_cap: null, pe_ratio: null });
const baseline = (cutoff: string, prices: Record<string, number>) => ({
  session_date: cutoff.slice(0, 10),
  cutoff,
  prices: new Map(Object.entries(prices)),
  barEnds: new Map(Object.keys(prices).map((symbol) => [symbol, Date.parse(cutoff)])),
});
// Every last close is 100.
const baselines = (first: Record<string, number>) => ({
  movers: baseline("2026-12-11T14:35:00Z", first),
  close: baseline("2026-12-10T21:00:00Z", Object.fromEntries(Object.keys(first).map((symbol) => [symbol, 100]))),
});

test("lists swings of 1% or more on both sides of the last close, biggest first", () => {
  const found = findReversals(
    [row("UP", 101), row("BIGUP", 105), row("DOWN", 97), row("SMALLNOW", 100.5), row("SMALLTHEN", 103), row("SAME", 95)],
    baselines({ UP: 99, BIGUP: 98, DOWN: 102, SMALLNOW: 97, SMALLTHEN: 99.5, SAME: 98 }),
    snapshot,
  );
  assert.ok("up" in found);
  assert.deepEqual(found.up.stocks.map((item) => item.row.symbol), ["BIGUP", "UP"]);
  assert.deepEqual(found.down.stocks.map((item) => item.row.symbol), ["DOWN"]);
  assert.equal(found.up.stocks[1].morning, -0.01);
});

test("keeps the 25 biggest and counts the rest", () => {
  const names = Array.from({ length: 30 }, (_, index) => `S${index}`);
  const found = findReversals(
    names.map((name) => row(name, 102)), baselines(Object.fromEntries(names.map((name) => [name, 98]))), snapshot,
  );
  assert.ok("up" in found);
  assert.equal(found.up.stocks.length, 25);
  assert.equal(found.up.total, 30);
});

test("gives a reason instead of an empty list", () => {
  for (const stored of [undefined, null, {}]) {
    assert.ok("reason" in findReversals([row("A", 101)], stored, snapshot));
  }
});
