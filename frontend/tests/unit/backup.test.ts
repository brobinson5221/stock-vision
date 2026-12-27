import assert from "node:assert/strict";
import { test } from "node:test";
import { BACKUP_SIZE_LIMIT, makeBackup, restoreBackup } from "../../src/features/screener/backup.ts";

const WATCH = "stock-vision:watchlist:v1";
const GROUPS = "stock-vision:watchlist-groups:v1";
const NOTES = "stock-vision:watchlist-notes:v1";
const TARGETS = "stock-vision:watchlist-targets:v1";
const DATES = "stock-vision:watchlist-dates:v1";
const RESEARCH = "stock-vision:research:v1";
const FILTERS = "stock-vision:filters:v1";
const JOURNAL = "stock-vision:journal:v1";

function memory(items: Record<string, unknown> = {}) {
  const saved = new Map(Object.entries(items).map(([key, value]) => [key, JSON.stringify(value)]));
  return {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
    read: (key: string) => JSON.parse(saved.get(key) ?? "null"),
  };
}

const full = {
  [WATCH]: ["AAA", "BBB"],
  [GROUPS]: { AAA: "Later" },
  [NOTES]: { BBB: "Check this" },
  [TARGETS]: { AAA: 12.5 },
  [DATES]: { BBB: "2027-01-05" },
  [RESEARCH]: { "ZZZ|risk": "Debt " },
  [FILTERS]: [{ name: "Cheap", q: "", sector: "", ranges: { max_price: "10" }, sortBy: "price", sortDir: "asc" }],
  [JOURNAL]: [{ symbol: "AAA", day: "2026-12-11", liked: false, why: "Too dear", price: 10 }],
};
const file = (data: unknown, extra = {}) => JSON.stringify({ app: "stock-vision-backup", version: 1, data, ...extra });

test("a backup restores into an empty browser unchanged", () => {
  const next = memory();
  const { ok, message } = restoreBackup(next, makeBackup(memory(full)).text);
  assert.equal(ok, true);
  assert.equal(message, "Added 2 stocks, 1 group, 1 note, 1 target price, 1 look-again date, 1 research answer, 1 saved filter, 1 journal entry.");
  for (const [key, value] of Object.entries(full)) assert.deepEqual(next.read(key), value);
});

test("restoring keeps everything already saved and adds only what is missing", () => {
  const here = memory({ [WATCH]: ["CCC", "AAA"], [GROUPS]: { AAA: "Mine" }, [NOTES]: { CCC: "New" } });
  const { message } = restoreBackup(here, makeBackup(memory(full)).text);
  assert.deepEqual(here.read(WATCH), ["CCC", "AAA", "BBB"]);
  assert.deepEqual(here.read(GROUPS), { AAA: "Mine" });
  assert.deepEqual(here.read(NOTES), { CCC: "New", BBB: "Check this" });
  assert.match(message, /Kept what you had for 1 entry that differs/);
});

test("restores research answers per question and drops junk", () => {
  const here = memory({ [RESEARCH]: { "AAA|risk": "Mine" } });
  const research = { "AAA|risk": "Theirs", "AAA|why": "New", "AAA|other": "x", "<b>|why": "x", "BBB|why": "  " };
  const { message } = restoreBackup(here, file({ research }));
  assert.deepEqual(here.read(RESEARCH), { "AAA|risk": "Mine", "AAA|why": "New" });
  assert.match(message, /Added 1 research answer\..*1 entry that differs.*Left out 3 entries/);
});

test("an empty backup changes nothing", () => {
  const here = memory(full);
  assert.equal(restoreBackup(here, makeBackup(memory()).text).message, "Nothing new to add.");
  for (const [key, value] of Object.entries(full)) assert.deepEqual(here.read(key), value);
});

test("refuses files that are not a readable backup, writing nothing", () => {
  const bad = ["not json", "[]", "{}", file([]), file({ watchlist: {} }), file({ notes: [] }),
    file({ watchlist: ["ZZZ"] }, { version: 2 })];
  for (const text of bad) {
    const here = memory({ [WATCH]: ["AAA"] });
    const { ok, message } = restoreBackup(here, text);
    assert.equal(ok, false, text);
    assert.match(message, /Nothing was changed/);
    assert.deepEqual(here.read(WATCH), ["AAA"]);
  }
});

test("leaves out invalid, unwatched, and over-limit entries and says so", () => {
  const symbols = Array.from({ length: 200 }, (_, index) => `S${index}`);
  const here = memory({ [WATCH]: symbols });
  const { message } = restoreBackup(here, file({ watchlist: ["<b>", "NEW"], notes: { NEW: "x" }, later: [] }));
  assert.deepEqual(here.read(WATCH), symbols);
  assert.equal(here.read(NOTES), null);
  assert.match(message, /Left out 3 entries/);
  assert.match(message, /can't restore/);
});

test("says when the browser won't keep the restored data", () => {
  const here = { getItem: () => null, setItem: () => { throw new Error("full"); } };
  assert.equal(restoreBackup(here, makeBackup(memory(full)).text).ok, false);
});

test("restoring brings back a journal answer this browser lacks, and never replaces one it has", () => {
  const open = { symbol: "AAA", day: "2026-12-11", liked: true, why: "Cheap", price: 10 };
  const answered = { ...open, answer: "Still do", answered: "2027-01-10" };
  const here = memory({ [JOURNAL]: [open] });
  assert.match(restoreBackup(here, file({ journal: [answered] })).message, /Added 1 journal answer\./);
  assert.deepEqual(here.read(JOURNAL), [answered]);
  for (const other of [open, { ...answered, answer: "No" }]) {
    restoreBackup(here, file({ journal: [other] }));
    assert.deepEqual(here.read(JOURNAL), [answered]);
  }
  // An answer to different words is not this entry's answer.
  const rewritten = memory({ [JOURNAL]: [{ ...open, why: "Changed my mind" }] });
  restoreBackup(rewritten, file({ journal: [answered] }));
  assert.deepEqual(rewritten.read(JOURNAL), [{ ...open, why: "Changed my mind" }]);
});

test("the biggest backup this page can make is still small enough to restore", () => {
  const symbols = Array.from({ length: 800 }, (_, index) => `ABCDE.${index}`);
  const wide = (length: number) => "€".repeat(length); // Three bytes a character.
  const each = <T>(count: number, value: T) => Object.fromEntries(symbols.slice(0, count).map((s) => [s, value]));
  const everything = memory({
    [WATCH]: symbols.slice(0, 200),
    [GROUPS]: each(200, wide(30)),
    [NOTES]: each(200, wide(100)),
    [TARGETS]: each(200, 123456.789),
    [DATES]: each(200, "2027-01-05"),
    [RESEARCH]: Object.fromEntries(symbols.slice(0, 200).flatMap((symbol) =>
      ["business", "why", "risk", "change"].map((id) => [`${symbol}|${id}`, wide(300)]))),
    [JOURNAL]: symbols.slice(0, 300).map((symbol) => ({
      symbol, day: "2026-12-11", liked: false, why: wide(500), price: 123456.789, answer: wide(500), answered: "2027-01-10",
    })),
  });
  const { text } = makeBackup(everything);
  assert.ok(Buffer.byteLength(text) < BACKUP_SIZE_LIMIT, `${Buffer.byteLength(text)} bytes`);
  const next = memory();
  assert.match(restoreBackup(next, text).message, /800 research answers, 300 journal entries\./);
});
