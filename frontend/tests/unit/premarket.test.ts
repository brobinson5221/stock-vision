import assert from "node:assert/strict";
import { test } from "node:test";
import { premarketView, readPremarket, SHOWN } from "../../src/features/private/premarket.ts";

// Monday January 4, 2027: the market opens at 14:30 UTC.
const DAY = "2027-01-04";
const at = (time: string) => Date.parse(`${DAY}T${time}Z`);
const row = (symbol: string, price: unknown = 101, more: object = {}) =>
  ({ symbol, price, previous: 100, as_of: `${DAY}T08:14:00-05:00`, ...more });
const stored = (rows: unknown[] = [row("AAPL")], more: object = {}) =>
  ({ day: DAY, rows, fetched_at: `${DAY}T13:30:00+00:00`, ...more });
const none = new Set<string>();
const view = (rows: unknown[], now = at("13:35:00"), watched = none, splits: { symbol: string; ex_date: string; old_rate: number; new_rate: number }[] = []) =>
  premarketView(readPremarket(stored(rows))!, now, watched, splits)!;
const symbols = (rows: { symbol: string }[]) => rows.map(({ symbol }) => symbol);

test("reads no row as null and anything unreadable as undefined", () => {
  assert.equal(readPremarket(null), null);
  for (const bad of [
    undefined, 5, "text", {}, stored([]), stored([row("AAPL")], { day: "soon" }), stored([row("AAPL")], { day: null }),
    stored([row("AAPL")], { fetched_at: "soon" }), stored([row("AAPL")], { fetched_at: null }),
    stored([row("AAPL")], { rows: "damaged" }), stored([null, "x", row("AAPL", 0)]),
  ]) {
    assert.equal(readPremarket(bad), undefined);
  }
});

test("leaves out only the rows it cannot read", () => {
  const read = readPremarket(stored([
    row("AAPL"), row("ZERO", 0), row("NEG", -1), row("TEXT", "101"), row("NAN", NaN), row("PREV", 101, { previous: 0 }),
    row("WHEN", 101, { as_of: "soon" }), row("OLD", 101, { as_of: "2026-12-31T08:14:00-05:00" }), { price: 101 }, null,
  ]))!;
  assert.deepEqual(symbols(read.rows), ["AAPL"]);
  assert.equal(read.rows[0].change.toFixed(2), "1.00");
});

test("shows only today's prices, by the Eastern date", () => {
  const read = readPremarket(stored())!;
  // 11:59 PM Sunday and 12:00 AM Tuesday in New York.
  assert.equal(premarketView(read, at("04:59:00"), none), null);
  assert.notEqual(premarketView(read, at("05:00:00"), none), null);
  assert.equal(premarketView(read, Date.parse("2027-01-05T05:00:00Z"), none), null);
});

test("ranks the biggest risers and fallers, and leaves flat stocks out of both", () => {
  const ranked = view([row("FLAT", 100), row("UP", 102), row("TINY", 100.001), row("TOP", 110), row("DOWN", 97), row("LOW", 90)]);
  assert.deepEqual(symbols(ranked.risers), ["TOP", "UP"]);
  assert.deepEqual(symbols(ranked.fallers), ["LOW", "DOWN"]);
});

test("keeps only the biggest ten each way, with ties in symbol order", () => {
  const rows = Array.from({ length: 15 }, (_, step) => row(`U${String(step).padStart(2, "0")}`, 101 + step))
    .concat(Array.from({ length: 15 }, (_, step) => row(`D${String(step).padStart(2, "0")}`, 99 - step)))
    .concat(row("TIE2", 200), row("TIE1", 200));
  const ranked = view(rows);
  assert.equal(ranked.risers.length, SHOWN);
  assert.equal(ranked.fallers.length, SHOWN);
  assert.deepEqual(symbols(ranked.risers).slice(0, 3), ["TIE1", "TIE2", "U14"]);
  assert.equal(ranked.fallers[0].symbol, "D14");
});

test("lists every watched stock with a price, whatever it moved", () => {
  const ranked = view([row("AAPL", 100), row("MSFT", 101), row("ZZZZ", 99)], undefined, new Set(["AAPL", "ZZZZ", "GONE"]));
  assert.deepEqual(symbols(ranked.mine), ["AAPL", "ZZZZ"]);
});

test("names a stock that splits today and never ranks it", () => {
  const split = (symbol: string, ex: string) => ({ symbol, ex_date: ex, old_rate: 1, new_rate: 4 });
  const ranked = view([row("AAPL", 25), row("MSFT", 101), row("NVDA", 99)], undefined, new Set(["AAPL"]),
    [split("AAPL", DAY), split("MSFT", "2027-01-05"), split("NVDA", "2026-12-31"), split("ABSENT", DAY)]);
  assert.deepEqual(ranked.split, ["AAPL"]);
  assert.deepEqual(symbols(ranked.fallers), ["NVDA"]);
  assert.deepEqual(symbols(ranked.mine), []);
});

test("says the time of the newest price", () => {
  const ranked = view([row("AAPL"), row("MSFT", 101, { as_of: `${DAY}T09:14:00-05:00` })]);
  assert.equal(ranked.asOf, at("14:14:00"));
});

test("calls prices old once a newer fetch is long due, before and after the open", () => {
  const fetched = (time: string, now: string) =>
    premarketView(readPremarket(stored([row("AAPL")], { fetched_at: `${DAY}T${time}Z` }))!, at(now), none)!;
  // Fetched at 8:30 AM ET.
  assert.equal(fetched("13:30:00", "14:05:00").old, false);
  assert.equal(fetched("13:30:00", "14:05:01").old, true);
  // Fetched at 9:15 ET, the last before the open, stays current all day.
  assert.equal(fetched("14:15:00", "20:00:00").old, false);
  // Fetches that stopped at 8:30 still count as old after the open.
  assert.equal(fetched("13:30:00", "20:00:00").old, true);
  assert.equal(fetched("14:15:00", "14:29:59").opened, false);
  assert.equal(fetched("14:15:00", "14:30:00").opened, true);
});
