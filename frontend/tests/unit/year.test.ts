import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addOpened, cleanMarks, cleanOpened, firstRecord, journalCalls, markCalls, markId, MARKS_KEY, MARKS_LIMIT, mostOpened,
  OPENED_KEY, OPENED_LIMIT, pickCalls, yearFrom, yearPicks,
} from "../../src/features/private/year.ts";
import { makeBackup, restoreBackup } from "../../src/features/screener/backup.ts";
import type { ScreenerRow } from "../../src/features/screener/browse.ts";
import type { JournalEntry } from "../../src/features/screener/journal.ts";

const TODAY = "2026-12-14";
const NOW = Date.parse("2026-12-14T22:00:00Z");
const noSplits = { fetched_at: "2026-12-14T21:00:00Z", rows: [] };
const split = (ex_date: string, symbol = "AAA") =>
  ({ ...noSplits, rows: [{ symbol, ex_date, old_rate: 1, new_rate: 2 }] });
const entry = (more: Partial<JournalEntry> = {}): JournalEntry =>
  ({ symbol: "AAA", day: "2026-12-01", liked: true, why: "Because", price: 100, ...more });
const row = (symbol: string, price: number | null, more: Partial<ScreenerRow> = {}) =>
  ({ symbol, name: symbol, sector: "Tech", price, ...more }) as ScreenerRow;

test("counts one opening per stock and day", () => {
  const once = addOpened({}, "AAA", TODAY);
  assert.deepEqual(once, { AAA: [TODAY] });
  assert.equal(addOpened(once, "AAA", TODAY), once);
  assert.deepEqual(addOpened(once, "AAA", "2026-12-15").AAA, [TODAY, "2026-12-15"]);
});

test("drops days older than the reviewed year, and stocks left with none", () => {
  const old = { AAA: ["2025-12-14", "2025-12-15"], BBB: ["2024-01-01"] };
  assert.equal(yearFrom(TODAY), "2025-12-15");
  assert.deepEqual(addOpened(old, "CCC", TODAY), { AAA: ["2025-12-15"], CCC: [TODAY] });
});

test("reads damaged saved records as empty", () => {
  for (const value of [undefined, null, 3, "x", []]) {
    assert.deepEqual(cleanOpened(value), {});
    assert.deepEqual(cleanMarks(value), {});
  }
  assert.deepEqual(cleanOpened({ "<b>": [TODAY], AAA: "x", BBB: ["2026-13-01", 4], CCC: [TODAY, TODAY] }),
    { CCC: [TODAY] });
  assert.deepEqual(cleanMarks({ a: null, b: { move: "1", day: TODAY }, c: { move: NaN, day: TODAY },
    d: { move: 1, day: "soon" }, e: { move: 0.1, day: TODAY, extra: 1 } }), { e: { move: 0.1, day: TODAY } });
  const many = Object.fromEntries(Array.from({ length: OPENED_LIMIT + 5 }, (_, at) => [`A${at}`, [TODAY]]));
  assert.equal(Object.keys(cleanOpened(many)).length, OPENED_LIMIT);
});

test("ranks the stocks opened most within the year", () => {
  const opened = { CCC: ["2026-12-01"], BBB: ["2026-12-01", "2026-12-02"], AAA: ["2026-12-03"],
    OLD: ["2025-12-14"], NEW: ["2026-12-15"] };
  assert.deepEqual(mostOpened(opened, TODAY), [
    { symbol: "BBB", days: 2 }, { symbol: "AAA", days: 1 }, { symbol: "CCC", days: 1 },
  ]);
  assert.equal(mostOpened(opened, TODAY, 1).length, 1);
});

test("checks a journal call against the shown price", () => {
  const marks = markCalls({}, [entry()], [row("AAA", 110)], noSplits, TODAY, NOW);
  assert.deepEqual(marks, { [markId(entry())]: { move: 0.1, day: TODAY } });
  // Nothing new the second time, so nothing is written again.
  assert.equal(markCalls(marks, [entry()], [row("AAA", 110)], noSplits, TODAY, NOW), marks);
});

test("restates a split that came after the entry", () => {
  const marks = markCalls({}, [entry()], [row("AAA", 55)], split("2026-12-07"), TODAY, NOW);
  assert.equal(marks[markId(entry())].move, 0.1);
});

test("leaves a call unchecked whenever the move could be wrong", () => {
  const check = (entries: JournalEntry[], rows: ScreenerRow[], splits = noSplits as Parameters<typeof markCalls>[3],
    session: string | undefined = TODAY, now = NOW) => markCalls({}, entries, rows, splits, session, now);
  const empty = {};
  const good = [row("AAA", 110)];
  assert.deepEqual(check([entry({ price: null })], good), empty);
  assert.deepEqual(check([entry()], [row("BBB", 110)]), empty);
  assert.deepEqual(check([entry()], [row("AAA", null)]), empty);
  assert.deepEqual(check([entry()], [row("AAA", 110, { older_bar: true })]), empty);
  assert.deepEqual(check([entry({ day: "2026-12-15" })], good), empty);
  assert.deepEqual(check([entry()], good, null), empty);
  assert.deepEqual(markCalls({}, [entry()], good, undefined, TODAY, NOW), empty);
  assert.deepEqual(markCalls({}, [entry()], good, noSplits, undefined, NOW), empty);
  assert.deepEqual(check([entry()], good, noSplits, TODAY, NOW + 5 * 86_400_000), empty);
  // Older than the list reaches.
  assert.deepEqual(check([entry({ day: "2026-09-01" })], good), empty);
  // The saved price may be from either side of a split this close to the entry.
  for (const day of ["2026-11-24", "2026-12-01", "2026-12-02"]) {
    assert.deepEqual(check([entry()], good, split(day)), empty, day);
  }
  assert.notDeepEqual(check([entry()], good, split("2026-11-23")), empty);
  assert.notDeepEqual(check([entry()], good, split("2026-12-01", "BBB")), empty);
});

test("keeps the last result once an entry can no longer be checked", () => {
  const saved = { [markId(entry({ day: "2026-09-01" }))]: { move: 0.5, day: "2026-11-01" } };
  assert.equal(markCalls(saved, [entry({ day: "2026-09-01" })], [row("AAA", 10)], noSplits, TODAY, NOW), saved);
});

test("never replaces a newer result with an older tab's prices", () => {
  const saved = { [markId(entry())]: { move: 0.5, day: "2026-12-15" } };
  assert.equal(markCalls(saved, [entry()], [row("AAA", 10)], noSplits, TODAY, NOW), saved);
});

test("a replaced entry does not borrow the old result", () => {
  const marks = markCalls({}, [entry()], [row("AAA", 110)], noSplits, TODAY, NOW);
  assert.equal(journalCalls([entry({ price: 200 })], marks, TODAY).unchecked, 1);
});

test("drops results of replaced entries only when there are too many", () => {
  const stale = Object.fromEntries(Array.from({ length: MARKS_LIMIT }, (_, at) => [`Z${at}|2026-12-01|1`,
    { move: 0, day: TODAY }]));
  const next = markCalls(stale, [entry()], [row("AAA", 110)], noSplits, TODAY, NOW);
  assert.deepEqual(Object.keys(next), [markId(entry())]);
});

test("ranks calls by which way they went for the owner", () => {
  const entries = [
    entry({ symbol: "UP", liked: true }), entry({ symbol: "DOWN", liked: false }),
    entry({ symbol: "LOST", liked: true }), entry({ symbol: "MISSED", liked: false }),
    entry({ symbol: "FLAT" }), entry({ symbol: "NONE" }), entry({ symbol: "OLD", day: "2025-12-14" }),
  ];
  const moves: Record<string, number> = { UP: 0.1, DOWN: -0.3, LOST: -0.2, MISSED: 0.4, FLAT: 0, OLD: 9 };
  const marks = Object.fromEntries(entries.flatMap((each) => (each.symbol in moves
    ? [[markId(each), { move: moves[each.symbol], day: TODAY }]] : [])));
  const calls = journalCalls(entries, marks, TODAY);
  assert.deepEqual(calls.best.map(({ entry: each }) => each.symbol), ["DOWN", "UP"]);
  assert.deepEqual(calls.worst.map(({ entry: each }) => each.symbol), ["MISSED", "LOST"]);
  assert.equal(calls.total, 6);
  assert.equal(calls.unchecked, 1);
});

test("ranks the year's scored picks by the size of the move", () => {
  const guesses = {
    "AAA 2026-12-01": { up: true, change: 0.02 }, "BBB 2026-12-01": { up: false, change: -0.05 },
    "CCC 2026-12-01": { up: true, change: -0.09 }, "DDD 2026-12-01": { up: false, change: 0.01 },
    "EEE 2026-12-01": { up: true, change: 0 }, "FFF 2026-12-01": { up: true },
    "GGG 2025-12-14": { up: true, change: 0.5 },
  };
  const picks = yearPicks(guesses, TODAY);
  assert.deepEqual(Object.keys(picks).length, 5);
  const { best, worst } = pickCalls(picks);
  assert.deepEqual(best.map(({ symbol }) => symbol), ["BBB", "AAA"]);
  assert.deepEqual(worst.map(({ symbol }) => symbol), ["CCC", "DDD"]);
  assert.deepEqual(pickCalls({}), { best: [], worst: [] });
});

test("finds the oldest record of the year, from any kind", () => {
  assert.equal(firstRecord({}, [], {}, TODAY), undefined);
  assert.equal(firstRecord({ AAA: ["2024-01-01", "2026-12-10"] }, [entry()], { "AAA 2026-11-30": { up: true } }, TODAY),
    "2026-11-30");
});

function memory(items: Record<string, unknown> = {}) {
  const saved = new Map(Object.entries(items).map(([key, value]) => [key, JSON.stringify(value)]));
  return {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
    read: (key: string) => JSON.parse(saved.get(key) ?? "null"),
  };
}

test("a backup adds missing opened days and newer journal results", () => {
  const here = memory({
    [OPENED_KEY]: { AAA: ["2026-12-01"] },
    [MARKS_KEY]: { a: { move: 0.1, day: "2026-12-01" }, b: { move: 0.2, day: "2026-12-09" } },
  });
  const there = memory({
    [OPENED_KEY]: { AAA: ["2026-12-02"], BBB: ["2026-12-03"] },
    [MARKS_KEY]: { a: { move: 0.3, day: "2026-12-08" }, b: { move: 0.9, day: "2026-12-02" }, c: { move: 0, day: TODAY } },
  });
  const { message } = restoreBackup(here, makeBackup(there).text);
  assert.deepEqual(here.read(OPENED_KEY), { AAA: ["2026-12-01", "2026-12-02"], BBB: ["2026-12-03"] });
  assert.deepEqual(here.read(MARKS_KEY), {
    a: { move: 0.3, day: "2026-12-08" }, b: { move: 0.2, day: "2026-12-09" }, c: { move: 0, day: TODAY },
  });
  assert.match(message, /1 opened stock, 1 opened stock's days, 1 journal result, 1 newer journal result/);
});
