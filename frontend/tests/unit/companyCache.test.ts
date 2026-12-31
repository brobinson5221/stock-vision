import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import * as cache from "../../src/features/private/companyCache.ts";

// client.ts, the other sign-in file, is covered by the sign-in tests in private.spec.ts.
const store = new Map<string, string>();
let broken = false;
const use = <T>(act: () => T): T => {
  if (broken) throw new Error("storage is off");
  return act();
};
Object.assign(globalThis, { window: { localStorage: {
  getItem: (key: string) => use(() => store.get(key) ?? null),
  setItem: (key: string, value: string) => use(() => void store.set(key, value)),
  removeItem: (key: string) => use(() => void store.delete(key)),
} } });

beforeEach(() => { store.clear(); broken = false; });

test("names are kept for under a quarter, and never from the future", () => {
  cache.saveCompanies(["a"], 1000, cache.cacheGeneration());
  assert.deepEqual(cache.savedCompanies(1000), ["a"]);
  assert.deepEqual(cache.savedCompanies(999 + cache.QUARTER_MS), ["a"]);
  assert.equal(cache.savedCompanies(1000 + cache.QUARTER_MS), undefined);
  assert.equal(cache.savedCompanies(999), undefined);
});

test("figures are kept only for the publish they came from, in the current shape", () => {
  cache.saveFigures("monday", ["b"], cache.cacheGeneration());
  assert.deepEqual(cache.savedFigures("monday"), ["b"]);
  assert.equal(cache.savedFigures("tuesday"), undefined);
  store.set("stock-vision:figures", JSON.stringify({ stamp: "monday", rows: ["old"] }));
  assert.equal(cache.savedFigures("monday"), undefined);
  // Saved before sales growth, margin and debt were downloaded.
  store.set("stock-vision:figures", JSON.stringify({ v: 2, stamp: "monday", rows: ["old"] }));
  assert.equal(cache.savedFigures("monday"), undefined);
});

test("signing out clears both, and a load still running cannot save them again", () => {
  const since = cache.cacheGeneration();
  cache.saveCompanies(["a"], 1000, since);
  cache.saveFigures("monday", ["b"], since);
  cache.clearCompanyCache();
  cache.saveCompanies(["a"], 1000, since);
  cache.saveFigures("monday", ["b"], since);
  assert.equal(store.size, 0);
});

test("damaged or unreachable storage reads as nothing saved and never throws", () => {
  for (const text of ["{", "null", "7", '"text"', "[]", '{"at":"now","rows":[1]}']) {
    store.set("stock-vision:companies", text);
    store.set("stock-vision:figures", text);
    assert.equal(cache.savedCompanies(1000), undefined, text);
    assert.equal(cache.savedFigures("monday"), undefined, text);
  }
  broken = true;
  cache.saveCompanies(["a"], 1000, cache.cacheGeneration());
  cache.clearCompanyCache();
  assert.equal(cache.savedCompanies(1000), undefined);
});
