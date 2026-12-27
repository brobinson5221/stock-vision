import assert from "node:assert/strict";
import { test } from "node:test";
import { makeBackup, restoreBackup } from "../../src/features/screener/backup.ts";
import { addDropped, cleanDropped, DROPPED_KEY, WATCHLIST_LIMIT, type Dropped } from "../../src/features/screener/watchlist.ts";

const entry = (day: string, price: number | null = 1) => ({ day, price });
const many = (count: number, day: string, prefix: string): Dropped =>
  Object.fromEntries(Array.from({ length: count }, (_, index) => [`${prefix}${index}`, entry(day)]));
function memory(dropped?: unknown) {
  const saved = new Map(dropped === undefined ? [] : [[DROPPED_KEY, JSON.stringify(dropped)]]);
  return {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
    read: () => cleanDropped(JSON.parse(saved.get(DROPPED_KEY) ?? "null")),
  };
}

test("damaged saved removals read as nothing instead of failing", () => {
  for (const junk of [undefined, null, 0, "text", true, [], [entry("2026-12-01")]]) {
    assert.deepEqual(cleanDropped(junk), {});
  }
  const bad = [null, 1, "x", [], {}, { day: "2026-12-01" }, { price: 1 }, entry("2026-99-99"), entry("12/01/2026"),
    entry("2026-12-01", 0), entry("2026-12-01", -1), entry("2026-12-01", Infinity), entry("2026-12-01", Number.NaN),
    { day: "2026-12-01", price: "12" }, { day: 20261201, price: 1 }];
  for (const value of bad) assert.deepEqual(cleanDropped({ AAA: value }), {});
  const keys = JSON.parse('{"__proto__":{"day":"2026-12-01","price":1},"aaa":{"day":"2026-12-01","price":1},"":{}}');
  assert.deepEqual(cleanDropped(keys), {});
});

test("extra saved fields are not carried along", () => {
  assert.deepEqual(cleanDropped({ "BRK.B": { ...entry("2026-12-01"), note: "x" } }), { "BRK.B": entry("2026-12-01") });
});

test("removing again replaces the entry and leaves the old object alone", () => {
  const before = { AAA: entry("2026-12-01", 5), BBB: entry("2026-12-01") };
  const after = addDropped(before, "AAA", "2026-12-01", 7);
  assert.deepEqual(Object.keys(after), ["BBB", "AAA"]);
  assert.deepEqual(after.AAA, entry("2026-12-01", 7));
  assert.deepEqual(before.AAA, entry("2026-12-01", 5));
});

test("past the limit the oldest removal day goes, whatever order it was saved in", () => {
  const full = many(WATCHLIST_LIMIT, "2026-12-02", "A");
  const next = addDropped(full, "NEW", "2026-12-03", 2);
  assert.equal(Object.keys(next).length, WATCHLIST_LIMIT);
  assert.equal(next.A0, undefined);
  assert.ok(next.NEW);
  // An older removal restored after newer ones must not outlive them.
  const mixed = cleanDropped({ ...full, OLD: entry("2020-01-01") });
  assert.equal(mixed.OLD, undefined);
  assert.ok(mixed.A0);
});

test("restoring into a full list adds nothing and removes nothing", () => {
  const full = many(WATCHLIST_LIMIT, "2026-12-02", "A");
  const here = memory(full);
  const { ok, message } = restoreBackup(here, makeBackup(memory({ NEW: entry("2026-12-03") })).text);
  assert.equal(ok, true);
  assert.match(message, /Left out 1/);
  assert.deepEqual(here.read(), full);
});

test("a full list survives a backup, and an older backup without it changes nothing", () => {
  const full = many(WATCHLIST_LIMIT, "2026-12-02", "A");
  const next = memory();
  restoreBackup(next, makeBackup(memory(full)).text);
  assert.deepEqual(next.read(), full);
  restoreBackup(next, JSON.stringify({ app: "stock-vision-backup", version: 1, data: { watchlist: [] } }));
  assert.deepEqual(next.read(), full);
});

test("a removed section of the wrong shape refuses the whole file", () => {
  const next = memory();
  const { ok } = restoreBackup(next, JSON.stringify({ app: "stock-vision-backup", version: 1, data: { dropped: [] } }));
  assert.equal(ok, false);
  assert.deepEqual(next.read(), {});
});
