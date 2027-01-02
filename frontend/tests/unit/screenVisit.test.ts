import assert from "node:assert/strict";
import { test } from "node:test";
import type { ScreenerRow } from "../../src/features/screener/browse.ts";
import { cleanFilters } from "../../src/features/screener/filters.ts";
import {
  cleanScreenVisit, cleanSeen, newOnScreens, nextScreenVisit, screenMatches, type ScreenVisit, type Seen,
} from "../../src/features/screener/screenVisit.ts";

const row = (symbol: string, price: number | null, pe_ratio: number | null = null): ScreenerRow =>
  ({ symbol, name: symbol, sector: "Tech", price, market_cap: null, pe_ratio });
const filter = (name: string, ranges: object, more: object = {}) => cleanFilters([{ name, ranges, ...more }])[0];
const cheap = filter("Cheap", { max_price: "10" });
const value = filter("Value", { max_pe_ratio: "15" });
const NOW = Date.parse("2026-12-11T15:00:00Z");
const MINUTE = 60_000;

/** One page load: the saved visit and matches go in, and the marks come out. */
function visits(filters = [cheap]) {
  let visit: ScreenVisit = cleanScreenVisit(undefined);
  let latest: Seen = {};
  return (rows: ScreenerRow[], minutes: number, now = filters, figures = true) => {
    ({ visit, latest } = nextScreenVisit(visit, latest, rows, now, figures, NOW + minutes * MINUTE));
    return Object.fromEntries(newOnScreens(visit.base, latest, now));
  };
}

test("marks a stock that joined a filter since the last visit, and not one that was there", () => {
  const load = visits();
  assert.deepEqual(load([row("AAA", 5), row("BBB", 20)], 0), {}); // The first visit has nothing to compare.
  assert.deepEqual(load([row("AAA", 5), row("BBB", 9)], 10), {}); // Same visit.
  // Half an hour away: compared with the last load, where BBB already matched.
  assert.deepEqual(load([row("AAA", 5), row("BBB", 9), row("CCC", 8)], 60), { CCC: ["Cheap"] });
  // A quick reload keeps the same comparison and the mark.
  assert.deepEqual(load([row("AAA", 5), row("BBB", 9), row("CCC", 8)], 61), { CCC: ["Cheap"] });
  // The next visit has seen it.
  assert.deepEqual(load([row("AAA", 5), row("BBB", 9), row("CCC", 8)], 200), {});
});

test("exactly half an hour away is still the same visit", () => {
  const load = visits();
  load([row("AAA", 20)], 0);
  load([row("AAA", 20)], 60);
  assert.deepEqual(load([row("AAA", 5)], 90), { AAA: ["Cheap"] });
  const again = visits();
  again([row("AAA", 20)], 0);
  assert.deepEqual(again([row("AAA", 5)], 30), {});
  assert.deepEqual(again([row("AAA", 5)], 61), {});
});

test("a new filter, or an edited one, starts over without marking everything", () => {
  const load = visits();
  load([row("AAA", 5), row("BBB", 20)], 0);
  const wider = filter("Cheap", { max_price: "50" });
  assert.deepEqual(load([row("AAA", 5), row("BBB", 20)], 60, [wider, value]), {});
  // Both are remembered from then on.
  assert.deepEqual(load([row("AAA", 5), row("BBB", 20, 9)], 200, [wider, value]), { BBB: ["Value"] });
});

test("renaming only the sort of a filter keeps its memory", () => {
  const load = visits();
  load([row("AAA", 20)], 0);
  const sorted = filter("Cheap", { max_price: "10" }, { sortBy: "price", sortDir: "desc" });
  assert.deepEqual(load([row("AAA", 5)], 60, [sorted]), { AAA: ["Cheap"] });
});

test("figures that have not loaded neither empty a filter nor mark it when they arrive", () => {
  const load = visits([value]);
  load([row("AAA", 5, 10)], 0);
  assert.deepEqual(load([row("AAA", 5)], 60, [value], false), {});
  assert.deepEqual(load([row("AAA", 5, 10), row("BBB", 5, 11)], 61), { BBB: ["Value"] });
});

test("a price filter works without the figures", () => {
  const load = visits();
  load([row("AAA", 20)], 0, [cheap], false);
  assert.deepEqual(load([row("AAA", 5)], 60, [cheap], false), { AAA: ["Cheap"] });
});

test("a stock with no price for a while does not count as joining again", () => {
  const load = visits();
  load([row("AAA", 5)], 0);
  assert.deepEqual(load([row("AAA", null)], 60), {});
  assert.deepEqual(load([row("AAA", 5)], 200), {});
});

test("one stock on two filters names both, and a deleted filter marks nothing", () => {
  const other = filter("Small", { max_price: "100" });
  const load = visits([cheap, other]);
  load([row("AAA", 500)], 0);
  assert.deepEqual(load([row("AAA", 5)], 60), { AAA: ["Cheap", "Small"] });
  assert.deepEqual(load([row("AAA", 5)], 61, [other]), { AAA: ["Small"] });
});

test("no rows, such as before a snapshot, forgets nothing", () => {
  const load = visits();
  load([row("AAA", 5)], 0);
  assert.deepEqual(load([], 60), {});
  assert.deepEqual(load([row("AAA", 5), row("BBB", 5)], 120), { BBB: ["Cheap"] });
});

test("a filter the rules refuse keeps what it had", () => {
  const broken = filter("Cheap", { min_price: "abc" });
  assert.deepEqual(screenMatches([row("AAA", 5)], [broken], {}, true), {});
});

test("damaged saved data reads as nothing", () => {
  for (const bad of [undefined, null, 7, "x", [], { a: null }, { a: { rule: 1, symbols: [] } }, { a: { rule: "r", symbols: [1] } }]) {
    assert.deepEqual(cleanSeen(bad), {});
  }
  assert.deepEqual(cleanScreenVisit(null), { seenAt: 0, base: {} });
  assert.deepEqual(cleanScreenVisit({ seenAt: "y", base: 4 }), { seenAt: 0, base: {} });
});
