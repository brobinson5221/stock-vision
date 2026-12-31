import assert from "node:assert/strict";
import { test } from "node:test";
import { marksFor, readAlertLog, sessionAt, type Alert } from "../../src/features/private/chartMarks.ts";
import { cleanNoteDays, setNoteDay } from "../../src/features/screener/watchlist.ts";

const entry = { symbol: "AAA", day: "2026-12-03", liked: true, why: "Cheap", price: 10 };
const input = { symbol: "AAA", sector: "Energy", journal: [], notes: {}, noteDays: {}, alerts: [] };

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
  assert.deepEqual(marks.map((mark) => [mark.day, mark.kind, mark.text]), [
    ["2027-01-04", "note", "You looked back: Still cheap"],
    ["2026-12-05", "note", "You disliked it: Too dear"],
    ["2026-12-04", "note", "Watchlist note: Check this"],
    ["2026-12-03", "note", "You liked it: Cheap"],
  ]);
});

test("a date never dates other words", () => {
  const noteDays = { AAA: { day: "2026-12-04", note: "Old words" } };
  assert.deepEqual(marksFor({ ...input, noteDays, notes: { AAA: "New words" } }), []);
  assert.deepEqual(marksFor({ ...input, noteDays }), []); // The note was cleared.
  assert.deepEqual(marksFor({ ...input, notes: { AAA: "Written before dates were kept" } }), []);
});

test("takes this stock's alerts and its sector's, and nobody else's", () => {
  const alert = (subject: string, side: Alert["side"], level: number | null): Alert =>
    ({ subject, side, level, day: "2026-12-04" });
  const marks = marksFor({
    ...input,
    alerts: [
      alert("AAA", "above", 250), alert("AAA", "below", 90.5), alert("AAA", "move", 5), alert("AAA", "unusual", 3),
      alert("Energy", "up", null), alert("Energy", "down", null),
      alert("BBB", "above", 1), alert("Utilities", "up", null),
    ],
  });
  assert.deepEqual(marks.map((mark) => mark.text), [
    "Alert: the price was $250.00 or higher.",
    "Alert: the price was $90.50 or lower.",
    "Alert: the price moved 5% or more in a day.",
    "Alert: the price moved at least 3 times its usual day.",
    "Alert: the Energy sector rose past your sector percent.",
    "Alert: the Energy sector fell past your sector percent.",
  ]);
  assert.ok(marks.every((mark) => mark.kind === "alert"));
});

test("reads the log, and refuses anything it does not understand", () => {
  const good = { subject: "AAA", side: "above", level: 5, day: "2026-12-04" };
  const sector = { subject: "Energy", side: "up", level: null, day: "2026-12-04" };
  assert.deepEqual(readAlertLog([good, sector]), [good, sector]);
  assert.deepEqual(readAlertLog([]), []);
  for (const bad of [
    null, {}, [null], [{ ...good, side: "sideways" }], [{ ...good, level: null }], [{ ...good, level: "5" }],
    [{ ...sector, level: 5 }], [{ ...good, day: "soon" }], [{ ...good, day: "2026-13-04" }], [{ ...good, subject: 7 }],
  ]) assert.equal(readAlertLog(bad), null, JSON.stringify(bad));
});

test("reads and words an unusual move and a saved filter match", () => {
  const unusual = { subject: "AAA", side: "unusual", level: 3, day: "2026-12-04" };
  const filter = { subject: "AAA", side: "filter", level: null, day: "2026-12-07", filter: "Cheap" };
  // The view's other rows carry a null filter name, which is not kept.
  const alerts = readAlertLog([{ ...unusual, filter: null }, filter]);
  assert.deepEqual(alerts, [unusual, filter]);
  assert.deepEqual(marksFor({ ...input, alerts: alerts! }).map((mark) => mark.text), [
    'Alert: it newly matched your saved filter "Cheap".',
    "Alert: the price moved at least 3 times its usual day.",
  ]);
  for (const bad of [{ ...filter, filter: null }, { ...filter, level: 1 }]) {
    assert.equal(readAlertLog([bad]), null, JSON.stringify(bad));
  }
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
