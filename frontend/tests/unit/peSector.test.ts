import assert from "node:assert/strict";
import { test } from "node:test";
import type { ScreenerRow } from "../../src/features/screener/browse.ts";
import { peText, sectorPes } from "../../src/features/private/peSector.ts";

const rows = (sector: string, ...values: (number | null)[]) =>
  values.map((pe_ratio) => ({ sector, pe_ratio }) as ScreenerRow);

test("the sector's middle uses only positive P/Es", () => {
  const middles = sectorPes([
    ...rows("Tech", 10, 20, 40, -500, 0, null),
    ...rows("Energy", 8, 12, -3),
    ...rows("Unclassified", 1, 2, 3),
  ]);
  assert.deepEqual([...middles], [["Tech", 20]]);
});

test("a missing or negative P/E never reads as below the sector", () => {
  assert.equal(peText(null, 20), "No P/E");
  assert.equal(peText(-5, 20), "No profit");
  assert.equal(peText(0, 20), "No profit");
  assert.equal(peText(10, 20), "50% below");
  assert.equal(peText(30, 20), "50% above");
  assert.equal(peText(20.01, 20), "At the middle");
  assert.equal(peText(10, undefined), "Too few to compare");
});
