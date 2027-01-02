import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { browseRows, expandAmount, StockRangeError, type ScreenerRow } from "../../src/features/screener/browse.ts";
import type { StockQuery } from "../../src/features/screener/api.ts";

interface Case {
  name: string;
  query: Record<string, string | number>;
  symbols?: string[];
  total?: number;
  near?: string[];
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
    if (item.near) assert.deepEqual(page.near.map((miss) => miss.symbol), item.near);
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

test("short amounts such as 500B and $1.5T filter like the full number", () => {
  assert.deepEqual(["500B", " $1.5t ", "4.91 T", "750m", "1.005B", "0.07525K", "2k", "12.5", "B", "1e3", "-5M"].map(expandAmount),
    ["500000000000", "1500000000000", "4910000000000", "750000000", "1005000000", "75.25", "2000", "12.5", "B", "1e3", "-5M"]);
  const rows: ScreenerRow[] = [{ symbol: "AAA", name: "A", sector: "S", price: 1, market_cap: 6e11, pe_ratio: 1 }];
  assert.equal(browseRows(rows, toQuery({ min_market_cap: "500B", max_market_cap: "1T" })).total, 1);
  assert.equal(browseRows(rows, toQuery({ min_market_cap: "1T" })).total, 0);
  assert.throws(() => browseRows(rows, toQuery({ min_market_cap: "5X" })), StockRangeError);
});

test("browsing leaves the source rows alone and handles no rows", () => {
  const rows: ScreenerRow[] = [...shared.items].reverse();
  const before = [...rows];
  browseRows(rows, toQuery({ sort_by: "price", sort_dir: "desc" }));
  assert.deepEqual(rows, before);
  assert.deepEqual(browseRows([], toQuery({})), { items: [], near: [], total: 0, sectors: [] });
});

test("equal values keep symbol order across a page boundary", () => {
  const rows: ScreenerRow[] = ["BBB", "CCC", "AAA"].map((symbol) =>
    ({ symbol, name: symbol, sector: "S", price: 1, market_cap: null, pe_ratio: symbol === "CCC" ? 1 : 25 }));
  const page = (offset: number) => browseRows(rows, toQuery({ sort_by: "pe_ratio", sort_dir: "desc", limit: 1, offset }));
  assert.deepEqual([page(0), page(1)].map((result) => result.items[0].symbol), ["AAA", "BBB"]);
});

test("company figures sort both ways with losses below zero and empty values last", () => {
  const rows = [["AAA", 5], ["BBB", null], ["CCC", -20], ["DDD", 0], ["EEE", undefined]].map(([symbol, value]) => ({
    symbol, name: symbol, sector: "S", price: 1, market_cap: null, pe_ratio: null,
    revenue_growth: value, net_margin: value, debt_to_equity: value,
    price_to_sales: value, price_to_book: value, return_on_equity: value, quick_ratio: value,
    payout_ratio: value, dividend_growth: value,
  })) as ScreenerRow[];
  const query = { q: "", sector: "", ranges: {}, limit: 10, offset: 0 };
  for (const sortBy of ["revenue_growth", "net_margin", "debt_to_equity",
    "price_to_sales", "price_to_book", "return_on_equity", "quick_ratio", "payout_ratio", "dividend_growth"] as const) {
    const order = (sortDir: "asc" | "desc") =>
      browseRows(rows, { ...query, sortBy, sortDir }).items.map(({ symbol }) => symbol);
    assert.deepEqual(order("asc"), ["CCC", "DDD", "AAA", "BBB", "EEE"], sortBy);
    assert.deepEqual(order("desc"), ["AAA", "DDD", "CCC", "BBB", "EEE"], sortBy);
  }
});
