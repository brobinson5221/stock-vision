import assert from "node:assert/strict";
import test from "node:test";
import { readBaselines } from "../../src/features/private/changes.ts";
import { findGaps } from "../../src/features/private/gaps.ts";

type Snapshot = Parameters<typeof findGaps>[2];
const on = (session_date: string) => ({ session_date }) as Snapshot;
const row = (symbol: string, price: number | null) =>
  ({ symbol, name: symbol, sector: "x", price, market_cap: null, pe_ratio: null });

/** `closeAt` and `openAt` are UTC cutoffs; each row is [symbol, close, minutes its bar is old]. */
function views(openAt: string, closeAt: string, open: [string, number, number?][], close: [string, number, number?][]) {
  const view = (screen: string, cutoff: string, rows: [string, number, number?][]) => ({
    screen, session_date: cutoff.slice(0, 10), cutoff,
    rows: rows.map(([symbol, value, old = 0]) => ({
      symbol, close: value, bar_end: new Date(Date.parse(cutoff) - old * 60_000).toISOString(),
    })),
  });
  return readBaselines([view("movers", openAt, open), view("close", closeAt, close)]);
}

// Friday December 11, 2026 opens at 14:30 UTC; Thursday the 10th closes at 21:00.
const OPEN = "2026-12-11T14:35:00Z";
const CLOSE = "2026-12-10T20:55:00Z";
const FRIDAY = on("2026-12-11");

test("lists gaps of 2% or more, largest first, and marks filled ones", () => {
  const baselines = views(OPEN, CLOSE,
    [["UPA", 10.2], ["UPB", 11], ["DOWN", 9.8], ["SMALL", 10.19]],
    [["UPA", 10], ["UPB", 10], ["DOWN", 10], ["SMALL", 10]]);
  const found = findGaps([row("UPA", 9.9), row("UPB", 11.11), row("DOWN", 9.9), row("SMALL", 10)], baselines, FRIDAY);
  assert.ok("up" in found);
  assert.deepEqual(found.up.map((gap) => [gap.symbol, gap.filled]), [["UPB", false], ["UPA", true]]);
  assert.deepEqual(found.down.map((gap) => [gap.symbol, gap.filled]), [["DOWN", false]]);
  assert.equal(found.up[0].sinceOpen.toFixed(4), "0.0100");
});

test("leaves out a stock with an old bar or no price", () => {
  const baselines = views(OPEN, CLOSE, [["OLD", 11], ["GONE", 11], ["LATE", 11, 6]],
    [["OLD", 10, 8], ["GONE", 10], ["LATE", 10]]);
  const found = findGaps([row("OLD", 11), row("GONE", null), row("LATE", 11)], baselines, FRIDAY);
  assert.deepEqual(found, { reason: "No stock has usable prices to compare right now." });
});

test("shows nothing unless both prices come from the right end of their session", () => {
  const prices: [string, number][] = [["AAA", 10]];
  const reason = (openAt: string, closeAt: string, day = openAt.slice(0, 10)) => {
    const found = findGaps([row("AAA", 10)], views(openAt, closeAt, prices, prices), on(day));
    return "reason" in found ? found.reason : "";
  };
  assert.equal(reason(OPEN, CLOSE), "");
  assert.match(reason(OPEN, "2026-12-09T20:55:00Z"), /Nothing was collected/);
  assert.match(reason(OPEN, "2026-12-10T17:15:00Z"), /stopped early/);
  assert.match(reason("2026-12-11T14:40:00Z", CLOSE), /first sweep is missing/);
  // A weekend, then a holiday (Christmas) after an early close at 1 PM.
  assert.equal(reason("2026-12-14T14:35:00Z", "2026-12-11T20:55:00Z"), "");
  assert.equal(reason("2026-12-28T14:35:00Z", "2026-12-24T17:55:00Z"), "");
});

test("says when comparison prices are loading or unreadable", () => {
  assert.deepEqual(findGaps([], undefined, FRIDAY), { reason: "Loading comparison prices…" });
  assert.deepEqual(findGaps([], null, FRIDAY), { reason: "Comparison prices are unavailable right now." });
});
