import assert from "node:assert/strict";
import test from "node:test";
import { findWeekMovers } from "../../src/features/private/week.ts";

const row = (symbol: string, price: number | null) => ({ symbol, price }) as never;
const history = (entries: Record<string, [number[], number[]]>) => ({
  session_date: "2026-12-11",
  bySymbol: new Map(Object.entries(entries).map(([symbol, [week, weekDays]]) => [symbol, { today: [], week, weekDays }])),
});

test("ranks moves from the oldest stored session and leaves out what it cannot compare", () => {
  const found = findWeekMovers(
    [row("UP", 110), row("BIG", 130), row("DOWN", 90), row("FLAT", 100), row("NEW", 50), row("GONE", null)],
    history({
      UP: [[100, 105], [3, 1]], BIG: [[100, 120], [3, 1]], DOWN: [[100, 95], [3, 2]], FLAT: [[100], [3]],
      NEW: [[40, 45], [2, 1]], GONE: [[100], [3]],
    }),
    "2026-12-11",
  );
  assert.ok(!("reason" in found));
  assert.equal(found.sessions, 3);
  assert.deepEqual(found.up.map((mover) => [mover.symbol, mover.move]), [["BIG", 0.3], ["UP", 0.1]]);
  assert.deepEqual(found.down.map((mover) => mover.symbol), ["DOWN"]);
  assert.equal(found.leftOut, 2);
});

test("says why there is no ranking", () => {
  const one = history({ UP: [[100], [1]] });
  const reason = (...args: Parameters<typeof findWeekMovers>) => (findWeekMovers(...args) as { reason: string }).reason;
  assert.match(reason([], undefined, "2026-12-11"), /Loading/);
  assert.match(reason([], null, "2026-12-11"), /unavailable/);
  assert.match(reason([], one, "2026-12-12"), /another session/);
  assert.match(reason([row("UP", 100)], one, "2026-12-11"), /two stored sessions/);
  assert.match(reason([row("UP", null)], history({ UP: [[100], [2]] }), "2026-12-11"), /No stock/);
});
