import assert from "node:assert/strict";
import { test } from "node:test";
import type { ScreenerRow } from "../../src/features/screener/browse.ts";
import { findCrosses } from "../../src/features/private/crosses.ts";
import type { PrivateSnapshot } from "../../src/features/private/data.ts";
import { previousSession } from "../../src/features/private/market.ts";

// Made-up prices. The shown session is Friday December 11.
const dates: string[] = [];
for (let date = "2026-12-11"; dates.length < 20;) {
  date = previousSession(date)!.date;
  dates.unshift(date);
}
// Every stored price is 100, except the previous session's.
const days = (previous: Record<string, number>) => dates.map((date, index) => ({
  session_date: date,
  cutoff: `${date}T21:00:00Z`,
  closes: new Map(["UP", "DOWN", "FLAT"].map((symbol) => [symbol, index === 19 ? previous[symbol] : 100])),
}));
const row = (symbol: string, price: number | null) => ({ symbol, price }) as ScreenerRow;
const snapshot = { session_date: "2026-12-11" } as PrivateSnapshot;
const previous = { UP: 90, DOWN: 110, FLAT: 110 };

test("lists a stock only when the latest price is on the other side of the average", () => {
  const found = findCrosses(
    [row("UP", 105), row("DOWN", 95), row("FLAT", 120), row("NEW", 50)], days(previous), snapshot,
  );
  assert.ok("up" in found);
  assert.deepEqual(found.up.map((cross) => [cross.symbol, cross.average]), [["UP", 99.5]]);
  assert.deepEqual(found.down.map((cross) => cross.symbol), ["DOWN"]);
  assert.equal(found.skipped, 1);
});

test("never averages fewer than 20 sessions in a row", () => {
  for (const stored of [days(previous).slice(1), days(previous).filter((_, index) => index !== 10)]) {
    const found = findCrosses([row("UP", 105)], stored, snapshot);
    assert.ok("reason" in found);
    assert.match(found.reason, /Not enough history yet/);
  }
});

test("withholds after an early stop, or with no stock to check", () => {
  const early = days(previous);
  early[19] = { ...early[19], cutoff: "2026-12-10T17:00:00Z" };
  const stopped = findCrosses([row("UP", 105)], early, snapshot);
  assert.ok("reason" in stopped && /stopped early/.test(stopped.reason));
  const none = findCrosses([row("UP", null)], days(previous), snapshot);
  assert.ok("reason" in none);
});
