import assert from "node:assert/strict";
import { test } from "node:test";
import { findSwings } from "../../src/features/private/calm.ts";
import type { PrivateSnapshot } from "../../src/features/private/data.ts";
import type { Histories } from "../../src/features/private/history.ts";

/** One session of seven half-hour prices between low and high. */
const day = (low: number, high: number) => [low, high, low, low, low, low, low];

function histories(stocks: Record<string, number[][]>): Histories {
  return {
    session_date: "2026-12-11",
    bySymbol: new Map(Object.entries(stocks).map(([symbol, sessions]) => [symbol, {
      today: [],
      week: sessions.flat(),
      // Oldest first, numbered so that the latest session is 1.
      weekDays: sessions.flatMap((prices, index) => prices.map(() => sessions.length - index)),
    }])),
  };
}

const at = (cutoff: string) =>
  ({ session_date: "2026-12-11", session_close: "2026-12-11T21:00:00Z", cutoff }) as PrivateSnapshot;

test("averages each session's swing and ranks the jumpiest first", () => {
  const found = findSwings(histories({
    CALM: [day(100, 101), day(200, 202)],
    WILD: [day(100, 110), day(100, 104)],
    NEW: [day(100, 150)],
  }), at("2026-12-11T21:00:00Z"));
  assert.equal(found.sessions, 2);
  assert.equal(found.leftOut, 1);
  assert.deepEqual(found.ranked.map((row) => [row.symbol, Math.round(row.swing * 1000) / 1000]),
    [["WILD", 0.07], ["CALM", 0.01]]);
});

test("leaves out a session that is still trading or barely collected", () => {
  const stocks = histories({ AAA: [day(100, 102), [100, 150], day(100, 130)] });
  const live = findSwings(stocks, at("2026-12-11T18:00:00Z"));
  assert.deepEqual([live.sessions, live.todayLeftOut, live.ranked[0].swing], [1, true, 0.02]);
  const closed = findSwings(stocks, at("2026-12-11T21:00:00Z"));
  assert.deepEqual([closed.sessions, closed.todayLeftOut, closed.ranked[0].swing], [2, false, 0.16]);
});

test("has nothing to rank without a long enough session", () => {
  assert.deepEqual(findSwings(histories({ AAA: [[1, 2, 3]] }), null).ranked, []);
});
