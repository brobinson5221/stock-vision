import assert from "node:assert/strict";
import { test } from "node:test";
import type { PrivateSnapshot } from "../../src/features/private/data.ts";
import { cleanVisit, nextVisit, VISIT_GAP, visitBaseline } from "../../src/features/private/visit.ts";

const snapshot = (cutoff: string, close: number) => ({
  session_date: cutoff.slice(0, 10), cutoff,
  rows: [{ symbol: "AAA", close, bar_end: cutoff }, { symbol: "BBB", close: null, bar_end: null }],
}) as unknown as PrivateSnapshot;

test("compares with the previous visit, and a quick return keeps the same comparison", () => {
  const first = nextVisit(null, snapshot("2026-12-10T21:00:00Z", 10), 0);
  assert.equal(visitBaseline(first), undefined);
  const watching = nextVisit(first, snapshot("2026-12-10T21:05:00Z", 11), VISIT_GAP);
  assert.equal(watching.base, null);
  const back = nextVisit(watching, snapshot("2026-12-11T16:00:00Z", 12), 3 * VISIT_GAP);
  assert.deepEqual([...visitBaseline(back)!.prices], [["AAA", 11]]);
  const refreshed = nextVisit(back, snapshot("2026-12-11T16:05:00Z", 13), 3 * VISIT_GAP + 1000);
  assert.deepEqual(refreshed.base, back.base);
});

test("treats missing or damaged saved data as no visit", () => {
  for (const value of [undefined, 1, {}, { seenAt: 1, latest: { cutoff: "x", prices: {} } },
    { seenAt: 1, latest: { session_date: "d", cutoff: "2026-12-11T16:00:00Z", prices: { AAA: "1" } } }]) {
    assert.equal(cleanVisit(value), null);
  }
});
