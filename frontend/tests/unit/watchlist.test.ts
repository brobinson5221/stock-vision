import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addToWatchlist, browserStorage, cleanGroups, cleanNotes, cleanWatchlist, NOTE_LIMIT, setNote, groupNames, readWatchlist, removeFromWatchlist, saveWatchlist,
  setGroup, WATCHLIST_KEY, WATCHLIST_LIMIT, cleanTargets, parseTarget, setTarget, targetDistance,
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
