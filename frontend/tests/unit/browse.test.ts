import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { browseRows, StockRangeError, type ScreenerRow } from "../../src/features/screener/browse.ts";
import type { StockQuery } from "../../src/features/screener/api.ts";

interface Case {
  name: string;
  query: Record<string, string | number>;
  symbols?: string[];
  total?: number;
  error?: "range";
}
const shared = JSON.parse(readFileSync(new URL("../../../tests/fixtures/browse_cases.json", import.meta.url), "utf8")) as {
  items: ScreenerRow[];
  cases: Case[];
  sectors: string[];
};

function toQuery(raw: Case["query"]): StockQuery {
  const ranges: StockQuery["ranges"] = {};
  for (const [key, value] of Object.entries(raw)) {
    if (/^(min|max)_/.test(key)) ranges[key as keyof StockQuery["ranges"]] = String(value);
  }
  return {
    limit: Number(raw.limit ?? 50), offset: Number(raw.offset ?? 0),
    q: String(raw.q ?? ""), sector: String(raw.sector ?? ""), ranges,
    sortBy: (raw.sort_by ?? "symbol") as StockQuery["sortBy"],
    sortDir: (raw.sort_dir ?? "asc") as StockQuery["sortDir"],
  };
}

for (const item of shared.cases) {
  test(`shared browse case: ${item.name}`, () => {
    const query = toQuery(item.query);
    if (item.error) {
      assert.throws(() => browseRows(shared.items, query), StockRangeError);
      return;
    }
    const page = browseRows(shared.items, query);
    assert.deepEqual(page.items.map((row) => row.symbol), item.symbols);
    assert.equal(page.total, item.total);
    assert.deepEqual(page.sectors, shared.sectors);
  });
}

test("a missing price sorts last both ways and fails any price bound", () => {
  const rows: ScreenerRow[] = [
    { symbol: "AAA", name: "A", sector: "S", price: null, market_cap: null, pe_ratio: null },
    { symbol: "BBB", name: "B", sector: "S", price: 5, market_cap: null, pe_ratio: null },
    { symbol: "CCC", name: "C", sector: "S", price: 9, market_cap: null, pe_ratio: null },
  ];
  const base = toQuery({ sort_by: "price" });
  assert.deepEqual(browseRows(rows, base).items.map((row) => row.symbol), ["BBB", "CCC", "AAA"]);
  assert.deepEqual(browseRows(rows, { ...base, sortDir: "desc" }).items.map((row) => row.symbol), ["CCC", "BBB", "AAA"]);
  assert.deepEqual(browseRows(rows, { ...base, ranges: { min_price: "0" } }).items.map((row) => row.symbol), ["BBB", "CCC"]);
});
