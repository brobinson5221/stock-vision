import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { browseRows } from "../../src/features/screener/browse.ts";
import { alertCriteria, sameCriteria } from "../../src/features/private/alertCriteria.ts";

const { items, cases } = JSON.parse(
  readFileSync(new URL("../../../tests/fixtures/filter_alert_cases.json", import.meta.url), "utf8"),
);

for (const { name, query, criteria, symbols } of cases) {
  test(`filter alert: ${name}`, () => {
    assert.deepEqual(alertCriteria(query), criteria);
    const found = browseRows(items, { sortBy: "symbol", sortDir: "asc", offset: 0, limit: 50, ...query });
    assert.deepEqual(found.items.map((row) => row.symbol), symbols);
  });
}

test("a filter the page refuses has no alert", () => {
  for (const ranges of [{ min_price: "abc" }, { min_price: "-1" }, { min_price: "2", max_price: "1" }, { max_pe_ratio: "1e999" }]) {
    assert.equal(alertCriteria({ q: "", sector: "", ranges }), null, JSON.stringify(ranges));
  }
});

test("sort is not part of the meaning; any criterion is", () => {
  const base = alertCriteria({ q: "a", sector: "Energy", ranges: { min_price: "5" } })!;
  assert.ok(sameCriteria(base, alertCriteria({ q: " A ", sector: "energy", ranges: { min_price: "5.0" } })!));
  for (const other of [{ q: "b" }, { sector: "" }, { ranges: { min_price: "6" } }, { ranges: {} }]) {
    const changed = alertCriteria({ q: "a", sector: "Energy", ranges: { min_price: "5" }, ...other })!;
    assert.ok(!sameCriteria(base, changed), JSON.stringify(other));
  }
});
