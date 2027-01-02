import assert from "node:assert/strict";
import { test } from "node:test";
import type { JournalEntry } from "../../src/features/screener/journal.ts";
import { allNotes, searchNotes } from "../../src/features/screener/notes.ts";

const journal: JournalEntry[] = [
  { symbol: "AAA", day: "2026-11-01", liked: true, why: "Steady seller", price: 10 },
  { symbol: "AAA", day: "2026-12-01", liked: false, why: "Too dear now", price: 20, answer: "Still dear", answered: "2027-01-01" },
];
const written = allNotes(
  { BBB: "Wait for results", AAA: "Watch the debt" },
  { BBB: { day: "2026-12-05", note: "Wait for results" }, AAA: { day: "2026-12-06", note: "An older note" } },
  journal, { "AAA|risk": "One big customer", "CCC|business": "Makes pumps" },
);

test("gathers every note, entry, answer and research answer by ticker", () => {
  assert.deepEqual(written.map(({ symbol, label, text, day }) => [symbol, label, text, day]), [
    ["AAA", "Watchlist note", "Watch the debt", undefined], // Its saved day belongs to another note.
    ["AAA", "Journal: disliked", "Too dear now", "2026-12-01"],
    ["AAA", "Journal answer", "Still dear", "2027-01-01"],
    ["AAA", "Journal: liked", "Steady seller", "2026-11-01"],
    ["AAA", "What could go wrong?", "One big customer", undefined],
    ["BBB", "Watchlist note", "Wait for results", "2026-12-05"],
    ["CCC", "What does the company do, and how does it make money?", "Makes pumps", undefined],
  ]);
  assert.equal(new Set(written.map(({ id }) => id)).size, written.length);
});

test("searches by every word, in the ticker, company, label or text, whatever the case", () => {
  const names = new Map([["CCC", "Made-up Water Works"]]);
  const texts = (query: string) => searchNotes(written, query, names).map(({ text }) => text);
  assert.equal(texts("").length, written.length);
  assert.equal(texts("   ").length, written.length);
  assert.deepEqual(texts("DEAR"), ["Too dear now", "Still dear"]);
  assert.deepEqual(texts("aaa dear still"), ["Still dear"]);
  assert.deepEqual(texts("water"), ["Makes pumps"]);
  assert.deepEqual(texts("go wrong"), ["One big customer"]);
  assert.deepEqual(texts("(.*"), []);
});

test("nothing written gives an empty list", () => {
  assert.deepEqual(allNotes({}, {}, [], {}), []);
});
