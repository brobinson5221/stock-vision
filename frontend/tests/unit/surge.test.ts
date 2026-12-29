import assert from "node:assert/strict";
import test from "node:test";
import { findSurges, readVolumeMarks, type VolumeMark } from "../../src/features/private/surge.ts";

const row = (symbol: string) =>
  ({ symbol, name: symbol, sector: "x", price: 1, market_cap: null, pe_ratio: null });
const mark = (session_date: string, volumes: Record<string, number>): VolumeMark =>
  ({ session_date, cutoff: `${session_date}T16:00:00Z`, volumes });

// Friday December 11, 2026 and the trading days before it.
const TODAY = "2026-12-11";
const EARLIER = ["2026-12-10", "2026-12-09", "2026-12-08", "2026-12-07", "2026-12-04"];
const history = (volumes: Record<string, number>, dates = EARLIER) => dates.map((date) => mark(date, volumes));
const find = (symbols: string[], marks: VolumeMark[], day = TODAY) => findSurges(symbols.map(row), marks, day);
const listed = (result: ReturnType<typeof find>) => {
  assert.ok("surges" in result, "reason" in result ? result.reason : "");
  return result.surges.map(({ row, times }) => [row.symbol, times]);
};
const reason = (result: ReturnType<typeof find>) => ("reason" in result ? result.reason : "");

test("lists stocks at twice their usual or more, biggest first", () => {
  const result = find(["A", "B", "C"], [
    mark(TODAY, { A: 200, B: 500, C: 199 }), ...history({ A: 100, B: 100, C: 100 }),
  ]);
  assert.deepEqual(listed(result), [["B", 5], ["A", 2]]);
});

test("usual is the middle day, so one wild day does not set it", () => {
  const marks = history({ A: 100 });
  marks[0] = mark(EARLIER[0], { A: 1_000_000 });
  assert.deepEqual(listed(find(["A"], [mark(TODAY, { A: 300 }), ...marks])), [["A", 3]]);
});

test("needs five earlier full days, and says how many there are", () => {
  assert.match(reason(find(["A"], [mark(TODAY, { A: 300 }), ...history({ A: 100 }, EARLIER.slice(1))])), /4 of the 5/);
  assert.match(reason(find(["A"], [mark(TODAY, { A: 300 })])), /0 of the 5/);
});

test("says when the shown day has no total, even with plenty of history", () => {
  assert.match(reason(find(["A"], history({ A: 100 }))), /first is taken at 10:00 AM/);
  assert.match(reason(find(["A"], [])), /first is taken/);
});

test("leaves early closes, non-trading days and later days out of the usual", () => {
  // November 27 closed at 1:00 PM, the 26th was Thanksgiving, the 28th a Saturday.
  const skipped = history({ A: 1 }, ["2026-11-27", "2026-11-26", "2026-11-28", "2026-12-14"]);
  const marks = [mark(TODAY, { A: 200 }), ...history({ A: 100 }), ...skipped];
  const result = find(["A"], marks);
  assert.deepEqual(listed(result), [["A", 2]]);
  assert.equal("days" in result && result.days, 5);
  assert.equal("early" in result && result.early, false);
});

test("flags a shown day that closes early", () => {
  const dates = ["2026-11-25", "2026-11-24", "2026-11-23", "2026-11-20", "2026-11-19"];
  const result = find(["A"], [mark("2026-11-27", { A: 200 }), ...history({ A: 100 }, dates)], "2026-11-27");
  assert.equal("early" in result && result.early, true);
});

test("uses only the newest twenty earlier days, whatever order they arrive in", () => {
  const recent = [...EARLIER, "2026-12-03", "2026-12-02", "2026-12-01", "2026-11-30", "2026-11-25", "2026-11-24",
    "2026-11-23", "2026-11-20", "2026-11-19", "2026-11-18", "2026-11-17", "2026-11-16", "2026-11-13", "2026-11-12",
    "2026-11-11"];
  const older = history({ A: 1 }, ["2026-11-10", "2026-11-09", "2026-11-06"]);
  const result = find(["A"], [...older, mark(TODAY, { A: 200 }), ...history({ A: 100 }, recent)]);
  assert.deepEqual(listed(result), [["A", 2]]);
  assert.equal("days" in result && result.days, 20);
});

test("counts stocks it cannot rank: no total today, too few days, or a usual of zero", () => {
  const marks = history({ A: 100, B: 100, Z: 0 });
  marks[0] = mark(EARLIER[0], { A: 100, B: 100, Z: 0 });
  const result = find(["A", "B", "NEW", "Z"], [mark(TODAY, { A: 100, NEW: 900, Z: 900 }), ...marks]);
  assert.deepEqual(listed(result), []);
  assert.equal("unranked" in result && result.unranked, 3);
});

test("shows thirty at most and keeps the full count", () => {
  const symbols = Array.from({ length: 35 }, (_, index) => `S${index}`);
  const volumes = (shares: number) => Object.fromEntries(symbols.map((symbol) => [symbol, shares]));
  const result = find(symbols, [mark(TODAY, volumes(300)), ...history(volumes(100))]);
  assert.equal(listed(result).length, 30);
  assert.equal("total" in result && result.total, 35);
});

test("rejects anything unexpected", () => {
  const good = mark(TODAY, { A: 1 });
  assert.deepEqual(readVolumeMarks([good]), [good]);
  assert.deepEqual(readVolumeMarks([]), []);
  for (const bad of [null, {}, [null], [{ ...good, volumes: null }], [{ ...good, cutoff: "x" }],
    [{ ...good, volumes: { A: -1 } }], [{ ...good, volumes: { A: "1" } }], [{ ...good, session_date: 1 }]]) {
    assert.equal(readVolumeMarks(bad), null, JSON.stringify(bad));
  }
});
