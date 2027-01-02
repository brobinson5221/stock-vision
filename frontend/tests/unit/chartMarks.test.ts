import assert from "node:assert/strict";
import { test } from "node:test";
import { marksFor, sessionAt } from "../../src/features/private/chartMarks.ts";
import { cleanNoteDays, setNoteDay } from "../../src/features/screener/watchlist.ts";

const entry = { symbol: "AAA", day: "2026-12-03", liked: true, why: "Cheap", price: 10 };
const input = { symbol: "AAA", journal: [], notes: {}, noteDays: {} };

test("lists journal entries, answers and the dated watchlist note, newest first", () => {
  const marks = marksFor({
    ...input,
    journal: [
      { ...entry, answer: "Still cheap", answered: "2027-01-04" },
      { ...entry, day: "2026-12-05", liked: false, why: "Too dear" },
      { ...entry, symbol: "BBB" },
    ],
    notes: { AAA: "Check this" },
    noteDays: { AAA: { day: "2026-12-04", note: "Check this" } },
  });
  assert.deepEqual(marks.map((mark) => [mark.day, mark.text]), [
    ["2027-01-04", "You looked back: Still cheap"],
    ["2026-12-05", "You disliked it: Too dear"],
    ["2026-12-04", "Watchlist note: Check this"],
    ["2026-12-03", "You liked it: Cheap"],
  ]);
});

test("a date never dates other words", () => {
  const noteDays = { AAA: { day: "2026-12-04", note: "Old words" } };
  assert.deepEqual(marksFor({ ...input, noteDays, notes: { AAA: "New words" } }), []);
  assert.deepEqual(marksFor({ ...input, noteDays }), []); // The note was cleared.
  assert.deepEqual(marksFor({ ...input, notes: { AAA: "Written before dates were kept" } }), []);
});

test("a day sits on the last session on or before it", () => {
  const sessions = ["2026-12-04", "2026-12-07", "2026-12-08"];
  assert.equal(sessionAt(sessions, "2026-12-07"), 1);
  assert.equal(sessionAt(sessions, "2026-12-06"), 0); // A weekend note sits on Friday.
  assert.equal(sessionAt(sessions, "2027-01-01"), 2);
  assert.equal(sessionAt(sessions, "2026-12-03"), -1);
  assert.equal(sessionAt([], "2026-12-07"), -1);
});

test("note dates are kept only with a real day and words, and go when the note does", () => {
  assert.deepEqual(cleanNoteDays({
    AAA: { day: "2026-12-04", note: "  Two   words " },
    BBB: { day: "soon", note: "x" },
    CCC: { day: "2026-13-04", note: "x" },
    DDD: { day: "2026-12-04", note: "" },
    "<b>": { day: "2026-12-04", note: "x" },
    EEE: null,
  }), { AAA: { day: "2026-12-04", note: "Two words" } });
  for (const bad of [undefined, null, [], "x", 4]) assert.deepEqual(cleanNoteDays(bad), {});
  const days = setNoteDay({}, "AAA", "2026-12-04", "x".repeat(150));
  assert.equal(days.AAA.note.length, 100);
  assert.deepEqual(setNoteDay(days, "AAA", "2026-12-05", ""), {});
});
