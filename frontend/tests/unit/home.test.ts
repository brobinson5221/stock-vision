import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanHome, HOME_KEY, HOME_LIMIT, movePickUp, togglePick } from "../../src/features/private/home.ts";
import { makeBackup, restoreBackup } from "../../src/features/screener/backup.ts";

function memory(items: Record<string, unknown> = {}) {
  const saved = new Map(Object.entries(items).map(([key, value]) => [key, JSON.stringify(value)]));
  return {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
    read: (key: string) => JSON.parse(saved.get(key) ?? "null"),
  };
}

test("damaged picks read as none, and only well-formed ids are kept once each", () => {
  for (const damaged of [undefined, null, "gaps", 7, {}, { 0: "gaps" }]) assert.deepEqual(cleanHome(damaged), []);
  assert.deepEqual(cleanHome(["gaps", "gaps", 3, null, "", "Gaps", "a b", "x".repeat(41), "newer-list"]),
    ["gaps", "newer-list"]);
  const many = Array.from({ length: HOME_LIMIT + 5 }, (_, at) => `list-${at}`);
  assert.equal(cleanHome(many).length, HOME_LIMIT);
  assert.equal(togglePick(cleanHome(many), "one-more").length, HOME_LIMIT);
});

test("a pick goes to the bottom, and unticking removes only it", () => {
  assert.deepEqual(togglePick(["gaps"], "highs"), ["gaps", "highs"]);
  assert.deepEqual(togglePick(["gaps", "highs"], "gaps"), ["highs"]);
});

test("moving up swaps with the shown pick above, past any this version cannot show", () => {
  const picks = ["gaps", "newer-list", "highs", "week"];
  const shown = ["gaps", "highs", "week"];
  assert.deepEqual(movePickUp(picks, "highs", shown), ["highs", "newer-list", "gaps", "week"]);
  assert.deepEqual(movePickUp(picks, "gaps", shown), picks);
  // Another tab unticked it, or the one above.
  assert.deepEqual(movePickUp(["week"], "highs", shown), ["week"]);
  assert.deepEqual(movePickUp(["highs"], "highs", shown), ["highs"]);
  assert.deepEqual(movePickUp(picks, "missing", shown), picks);
});

test("a backup carries the picks, and a restore only adds them", () => {
  const { text, summary } = makeBackup(memory({ [HOME_KEY]: ["gaps", "newer-list"] }));
  assert.match(summary, /2 opening page picks/);
  const fresh = memory();
  restoreBackup(fresh, text);
  assert.deepEqual(fresh.read(HOME_KEY), ["gaps", "newer-list"]);
  const here = memory({ [HOME_KEY]: ["week", "gaps"] });
  assert.match(restoreBackup(here, text).message, /Added 1 opening page pick\./);
  assert.deepEqual(here.read(HOME_KEY), ["week", "gaps", "newer-list"]);
});

test("a backup from before the opening page leaves the picks alone", () => {
  const here = memory({ [HOME_KEY]: ["week"] });
  restoreBackup(here, JSON.stringify({ app: "stock-vision-backup", version: 1, data: { watchlist: ["AAA"] } }));
  assert.deepEqual(here.read(HOME_KEY), ["week"]);
});
