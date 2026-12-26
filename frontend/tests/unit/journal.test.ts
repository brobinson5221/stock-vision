import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addEntry, answerEntry, askDay, cleanJournal, entryId, isAsking, JOURNAL_LIMIT, type JournalEntry,
} from "../../src/features/screener/journal.ts";

const entry: JournalEntry = { symbol: "AAA", day: "2026-12-11", liked: true, why: "Cheap", price: 10 };

test("asks 30 days later, across a year end, until answered", () => {
  assert.equal(askDay(entry.day), "2027-01-10");
  assert.equal(isAsking(entry, "2027-01-09"), false);
  assert.equal(isAsking(entry, "2027-01-10"), true);
  assert.equal(isAsking(entry, "2027-03-01"), true);
  const [answered] = answerEntry([entry], entryId(entry), " Still do ", "2027-01-10");
  assert.equal(answered.answer, "Still do");
  assert.equal(isAsking(answered, "2027-01-11"), false);
});

test("drops damaged entries and keeps one per stock and day", () => {
  assert.deepEqual(cleanJournal([
    null, 3, { ...entry, symbol: "<b>" }, { ...entry, why: "  " }, { ...entry, liked: "yes" }, { ...entry, day: "today" },
    { ...entry, price: -1, answer: "no day" }, entry,
  ]), [{ ...entry, price: null }]);
  assert.deepEqual(addEntry([entry], { ...entry, why: "Changed" }), [{ ...entry, why: "Changed" }]);
});

test("a full journal keeps every entry it has", () => {
  const full = cleanJournal(Array.from({ length: JOURNAL_LIMIT }, (_, index) => ({ ...entry, symbol: `A${index}` })));
  assert.deepEqual(addEntry(full, { ...entry, symbol: "NEW" }), full);
  assert.equal(addEntry(full, { ...entry, symbol: "A0", why: "Changed" }).length, JOURNAL_LIMIT);
});
