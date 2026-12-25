import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addToWatchlist, browserStorage, cleanGroups, cleanNotes, cleanWatchlist, NOTE_LIMIT, setNote, groupNames, readWatchlist, removeFromWatchlist, saveWatchlist,
  pasteTickers, setGroup, WATCHLIST_KEY, WATCHLIST_LIMIT, cleanTargets, parseTarget, setTarget, targetDistance, cleanDates, isDue, localDay, setDate,
} from "../../src/features/screener/watchlist.ts";

function memory(initial?: string) {
  const items = new Map<string, string>(initial === undefined ? [] : [[WATCHLIST_KEY, initial]]);
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
}

test("cleaning keeps valid unique tickers in order and drops everything else", () => {
  assert.deepEqual(cleanWatchlist(["AAPL", "msft", "BRK.B", "AAPL", 7, null, "", "A B", "<img>"]), ["AAPL", "BRK.B"]);
  assert.deepEqual(cleanWatchlist("AAPL"), []);
  assert.deepEqual(cleanWatchlist({ 0: "AAPL" }), []);
});

test("the list stops at the limit", () => {
  const many = Array.from({ length: WATCHLIST_LIMIT + 20 }, (_, index) => `S${index}`);
  assert.equal(cleanWatchlist(many).length, WATCHLIST_LIMIT);
  assert.equal(addToWatchlist(cleanWatchlist(many), "NEWX").length, WATCHLIST_LIMIT);
});

test("adding and removing are idempotent", () => {
  assert.deepEqual(addToWatchlist(["AAPL"], "MSFT"), ["AAPL", "MSFT"]);
  assert.deepEqual(addToWatchlist(["AAPL"], "AAPL"), ["AAPL"]);
  assert.deepEqual(removeFromWatchlist(["AAPL", "MSFT"], "AAPL"), ["MSFT"]);
  assert.deepEqual(removeFromWatchlist(["MSFT"], "AAPL"), ["MSFT"]);
});

test("reading survives missing, damaged, or blocked storage", () => {
  assert.deepEqual(readWatchlist(undefined), []);
  assert.deepEqual(readWatchlist(memory()), []);
  assert.deepEqual(readWatchlist(memory("not json")), []);
  assert.deepEqual(readWatchlist(memory('{"a":1}')), []);
  assert.deepEqual(readWatchlist(memory('["AAPL","bad value","MSFT"]')), ["AAPL", "MSFT"]);
  assert.deepEqual(readWatchlist({ getItem: () => { throw new Error("blocked"); } }), []);
});

test("saving round-trips and reports a refusing browser", () => {
  const storage = memory();
  assert.equal(saveWatchlist(storage, ["AAPL", "MSFT"]), true);
  assert.deepEqual(readWatchlist(storage), ["AAPL", "MSFT"]);
  assert.equal(saveWatchlist({ setItem: () => { throw new Error("quota"); } }, ["AAPL"]), false);
  assert.equal(saveWatchlist(undefined, ["AAPL"]), false);
});

test("storage that throws when looked up gives no storage, not a crash", () => {
  const blocked = { get localStorage(): Storage { throw new DOMException("denied", "SecurityError"); } };
  assert.equal(browserStorage(blocked), undefined);
  assert.deepEqual(readWatchlist(browserStorage(blocked)), []);
  assert.equal(saveWatchlist(browserStorage(blocked), ["AAPL"]), false);
});

test("groups keep valid tickers with a short name, and an empty name removes one", () => {
  const groups = cleanGroups({ AAPL: "  Tech  ", "bad ticker": "x", MSFT: "", NVDA: 7, TSLA: "y".repeat(40) });
  assert.deepEqual(groups, { AAPL: "Tech", TSLA: "y".repeat(30) });
  assert.deepEqual(cleanGroups(["AAPL"]), {});
  assert.deepEqual(setGroup(groups, "TSLA", ""), { AAPL: "Tech" });
  assert.deepEqual(setGroup(groups, "AAPL", "Core"), { AAPL: "Core", TSLA: "y".repeat(30) });
  assert.deepEqual(groupNames({ AAPL: "b", MSFT: "a", IBM: "c" }, ["AAPL", "MSFT"]), ["a", "b"]);
});

test("group names are kept as a list shows them", () => {
  assert.deepEqual(cleanGroups({ AAPL: " Long   term " }), { AAPL: "Long term" });
});

test("a note is one tidy line, capped, and an empty one removes it", () => {
  assert.deepEqual(cleanNotes({ AAPL: "  buy\n later ", bad: "x", MSFT: 7 }), { AAPL: "buy later" });
  assert.equal(setNote({}, "AAPL", "n".repeat(NOTE_LIMIT + 1)).AAPL.length, NOTE_LIMIT);
  assert.deepEqual(setNote({ AAPL: "old", MSFT: "keep" }, "AAPL", " "), { MSFT: "keep" });
});

test("pasted tickers are split, matched against the known list and capped at the limit", () => {
  const known = ["AAPL", "MSFT", "BRK.B", "NVDA"];
  assert.deepEqual(pasteTickers(["AAPL"], " aapl, msft;\nbrk.b\tMSFT nope,,", known), {
    next: ["AAPL", "MSFT", "BRK.B"], added: ["MSFT", "BRK.B"], already: ["AAPL"], notFound: ["NOPE"], noRoom: [],
  });
  assert.deepEqual(pasteTickers([], "brk-b BRK/B brk.b no-pe", known).added, ["BRK.B"]);
  assert.deepEqual(pasteTickers([], "no-pe", known).notFound, ["NO-PE"]);
  const full = Array.from({ length: WATCHLIST_LIMIT - 1 }, (_, index) => `S${index}`);
  const result = pasteTickers(full, "MSFT NVDA", known);
  assert.deepEqual([result.added, result.noRoom, result.next.length], [["MSFT"], ["NVDA"], WATCHLIST_LIMIT]);
});

test("targets keep only positive prices, and an empty box removes one", () => {
  assert.deepEqual(cleanTargets({ AAPL: 90.5, MSFT: "90", IBM: -1, KO: 0, "bad value": 5, T: null }), { AAPL: 90.5 });
  assert.deepEqual(cleanTargets([1]), {});
  assert.deepEqual(setTarget({ AAPL: 90, KO: 50 }, "AAPL", undefined), { KO: 50 });
  assert.equal(parseTarget(" $1,250.50 "), 1250.5);
  assert.equal(parseTarget("  "), undefined);
  assert.equal(parseTarget("90,5"), null);
  assert.equal(parseTarget("abc"), null);
  assert.equal(parseTarget("-3"), null);
});

test("the distance says which side of the target the price is on", () => {
  assert.equal(targetDistance(105, 100), "5.00% above target");
  assert.equal(targetDistance(95, 100), "5.00% below target");
  assert.equal(targetDistance(100.001, 100), "At target");
});

test("dates keep only real day strings, and an empty one removes it", () => {
  assert.deepEqual(cleanDates({ AAPL: "2027-01-05", MSFT: "soon", KO: 5, "bad value": "2027-01-05" }), { AAPL: "2027-01-05" });
  assert.deepEqual(setDate({ AAPL: "2027-01-05", KO: "2027-02-01" }, "AAPL", ""), { KO: "2027-02-01" });
});

test("a date is due on the viewer's own day and stays due after it", () => {
  const today = localDay(new Date(2027, 0, 5, 23, 59));
  assert.equal(today, "2027-01-05");
  assert.equal(isDue("2027-01-05", today), true);
  assert.equal(isDue("2026-12-31", today), true);
  assert.equal(isDue("2027-01-06", today), false);
  assert.equal(isDue(undefined, today), false);
});
