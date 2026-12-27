import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addEntry, answerEntry, askDay, cleanJournal, entryId, isAsking, JOURNAL_LIMIT, JOURNAL_TEXT_LIMIT, type JournalEntry,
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

test("a date that is not on the calendar never gets through to the page", () => {
  for (const day of ["2026-13-01", "2026-02-30", "2026-00-10", "9999-99-99", "2026-1-1", " 2026-12-11"]) {
    assert.deepEqual(cleanJournal([{ ...entry, day }]), [], day);
    assert.deepEqual(cleanJournal([{ ...entry, answer: "A", answered: day }]), [entry], day);
  }
  assert.equal(cleanJournal([{ ...entry, day: "2028-02-29" }]).length, 1);
});

test("asks on the thirtieth calendar day over clock changes, month ends and leap days", () => {
  assert.equal(askDay("2027-02-14"), "2027-03-16"); // Spring clock change.
  assert.equal(askDay("2026-10-15"), "2026-11-14"); // Autumn clock change.
  assert.equal(askDay("2028-01-31"), "2028-03-01");
});

test("cleaning an entry twice changes nothing, and junk of any shape is dropped without throwing", () => {
  const long = `${"a".repeat(JOURNAL_TEXT_LIMIT - 1)} tail`;
  const once = cleanJournal([{ ...entry, why: `  ${long}  `, answer: long, answered: "2027-01-10", extra: "x" }]);
  assert.deepEqual(cleanJournal(once), once);
  assert.equal("extra" in once[0], false);
  const junk: unknown[] = [undefined, null, 0, "text", true, {}, [], [[]], [undefined], [NaN], [{ symbol: 1 }],
    { length: 3 }, [{ ...entry, symbol: ["AAA"] }], [{ ...entry, day: 20261211 }], [{ ...entry, why: {} }],
    JSON.parse('[{"__proto__":{"symbol":"AAA"}}]')];
  for (const value of junk) assert.deepEqual(cleanJournal(value), [], JSON.stringify(value));
  for (const price of [0, -0, Infinity, NaN, "10", null, undefined]) {
    assert.equal(cleanJournal([{ ...entry, price }])[0].price, null, String(price));
  }
});

test("answering touches only the entry asked about", () => {
  const two = [entry, { ...entry, day: "2026-12-12" }, { ...entry, symbol: "BBB" }];
  const next = answerEntry(two, entryId(two[1]), "Yes", "2027-02-01");
  assert.deepEqual([next[0], next[2]], [two[0], two[2]]);
  assert.equal(next[1].answer, "Yes");
  assert.equal(answerEntry(next, entryId(two[1]), "Later", "2027-03-01")[1].answer, "Yes");
  assert.deepEqual(answerEntry(two, "ZZZ|2026-12-11", "Yes", "2027-02-01"), two);
  assert.deepEqual(answerEntry(two, entryId(two[0]), "   ", "2027-02-01"), two);
});
