import assert from "node:assert/strict";
import test from "node:test";
import { readHistory } from "../../src/features/private/history.ts";
import { findStreaks } from "../../src/features/private/streaks.ts";

type Snapshot = Parameters<typeof findStreaks>[2];
// Friday, December 11; the four sessions before it are Monday to Thursday.
const snapshot = { session_date: "2026-12-11" } as Snapshot;
const days = ["11", "10", "09", "08", "07"].map((day) => ({
  session_date: `2026-12-${day}`, status: "collecting" as const,
}));
const row = (symbol: string, price: number | null = 100) =>
  ({ symbol, name: symbol, sector: "x", price, market_cap: null, pe_ratio: null });

/** One price per session, oldest first; null is a session the stock has no price for. */
const history = (stocks: Record<string, (number | null)[]>) => readHistory(Object.entries(stocks).map(
  ([symbol, values]) => {
    const kept = values.flatMap((value, index) => (value === null ? [] : [[value, values.length - index]]));
    return {
      symbol, session_date: "2026-12-11", today: [],
      week: kept.map(([value]) => value), week_days: kept.map(([, back]) => back),
    };
  },
));

function found(stocks: Record<string, (number | null)[]>, collected = days) {
  const result = findStreaks(Object.keys(stocks).map((symbol) => row(symbol)), history(stocks), snapshot, collected);
  assert.ok(!("reason" in result), "reason" in result ? result.reason : "");
  const brief = (list: typeof result.up) => list.map(({ symbol, days, orMore }) => [symbol, days, orMore]);
  return { up: brief(result.up), down: brief(result.down), sessions: result.sessions, result };
}

test("lists three or more sessions in one direction, longest first", () => {
  const { up, down, result } = found({
    THREE: [50, 40, 41, 42, 43],
    FOUR: [1, 2, 3, 4, 5],
    TWO: [5, 9, 7, 8, 9],
    FLAT: [1, 2, 3, 3, 4],
    FALL: [9, 8, 7, 6, 5],
  });
  assert.deepEqual(up, [["FOUR", 4, true], ["THREE", 3, false]]);
  assert.deepEqual(down, [["FALL", 4, true]]);
  assert.equal(result.up[1].change, (43 - 40) / 40);
});

test("takes the last stored price of each session", () => {
  const values = readHistory([{ symbol: "A", session_date: "2026-12-11", today: [],
    week: [9, 1, 9, 2, 9, 3, 4], week_days: [4, 4, 3, 3, 2, 2, 1] }]);
  const result = findStreaks([row("A")], values, snapshot, days);
  assert.ok(!("reason" in result));
  assert.equal(result.up[0].days, 3);
});

test("a missing price ends the streak, and it may be longer", () => {
  assert.deepEqual(found({ A: [null, 1, 2, 3, 4] }).up, [["A", 3, true]]);
  assert.deepEqual(found({ A: [1, null, 2, 3, 4], B: [1, 2, 3, 4, 5] }).up, [["B", 4, true]]);
});

test("never counts across a skipped session", () => {
  const short = found({ A: [1, 2, 3, 4, 5] }, days.filter((day) => day.session_date !== "2026-12-07"));
  assert.equal(short.sessions, 4);
  assert.deepEqual(short.up, [["A", 3, true]]);
  const skipped = findStreaks([row("A")], history({ A: [1, 2, 3, 4, 5] }), snapshot,
    days.filter((day) => day.session_date !== "2026-12-09"));
  assert.ok("reason" in skipped && skipped.reason.includes("Stored now: 2."));
});

test("says why instead of showing empty lists", () => {
  const rows = [row("A")];
  const some = history({ A: [1, 2, 3, 4, 5] });
  const reason = (result: ReturnType<typeof findStreaks>) => ("reason" in result ? result.reason : "");
  assert.match(reason(findStreaks(rows, undefined, snapshot, days)), /Loading/);
  assert.match(reason(findStreaks(rows, null, snapshot, days)), /unavailable/);
  assert.match(reason(findStreaks(rows, some, { session_date: "2026-12-14" } as Snapshot, days)), /no price history/);
  assert.match(reason(findStreaks([row("A", null)], some, snapshot, days)), /No stock/);
});
