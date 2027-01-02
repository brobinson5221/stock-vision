import assert from "node:assert/strict";
import { test } from "node:test";
import type { ScreenerRow } from "../../src/features/screener/browse.ts";
import { arrange, cleanLayouts, EXPORT_LIMIT, fetchAllRows, tableColumns, toCsv } from "../../src/features/screener/csv.ts";

const row = (symbol: string, extra: Partial<ScreenerRow> = {}): ScreenerRow =>
  ({ symbol, name: "Synthetic Co", sector: "Technology", price: 12.5, market_cap: null, pe_ratio: -3, ...extra });

test("writes raw numbers, blanks, quotes, and defuses formulas", () => {
  const csv = toCsv([row("TESTA", { name: 'Comma, "quote" Co', sector: "=1+1" })], tableColumns());
  assert.equal(csv, "Symbol,Company,Sector,Price (USD),Market cap (USD),P/E ratio,Dividend yield (%),Past-year profit per share (USD),Sales growth (%),Profit margin (%),Debt to equity,Price to sales,Price to book,Return on equity (%),Quick ratio,Payout ratio (%),\"Dividend growth, 5 years (%)\"\r\n" +
    'TESTA,"Comma, ""quote"" Co",\'=1+1,12.5,,-3,,,,,,,,,,,\r\n');
});

test("a change screen has its own columns, and bar times are added when present", () => {
  const csv = toCsv([row("TESTA", { change_pct: -1.5, baseline_price: 13, bar_end: "2026-01-02T15:00:00Z" })], tableColumns("Before"));
  assert.equal(csv, "Symbol,Change (%),Company,Price (USD),Before,Sector,Bar ended\r\n" +
    "TESTA,-1.5,Synthetic Co,12.5,13,Technology,2026-01-02T15:00:00Z\r\n");
});

test("adds extra columns that have text, such as the watchlist group, but not button columns", () => {
  const csv = toCsv([row("TESTA")], tableColumns(), [
    { header: "Group", render: () => null, text: () => "@later" },
    { header: "Watchlist", render: () => null },
  ]);
  assert.equal(csv.split("\r\n")[0].split(",").at(-1), "Group");
  assert.equal(csv.split("\r\n")[1].split(",").at(-1), "'@later");
});

test("reads every page and stops at the limit", async () => {
  const offsets: number[] = [];
  const pages = (total: number) => async (_signal: AbortSignal, query: { offset: number; limit: number }) => {
    offsets.push(query.offset);
    const items = Array.from({ length: Math.min(query.limit, total - query.offset) }, (_, i) => row(`T${query.offset + i}`));
    return { items, total } as never;
  };
  const query = { limit: 50, offset: 50, q: "", sector: "", ranges: {}, sortBy: "symbol", sortDir: "asc" } as const;
  const signal = new AbortController().signal;
  assert.equal((await fetchAllRows(pages(250), signal, query)).rows.length, 250);
  assert.deepEqual(offsets, [0, 100, 200]);
  const cut = await fetchAllRows(pages(EXPORT_LIMIT + 500), signal, query);
  assert.deepEqual([cut.rows.length, cut.total], [EXPORT_LIMIT, EXPORT_LIMIT + 500]);
  assert.equal((await fetchAllRows(pages(0), signal, query)).rows.length, 0);
});

test("orders and pins columns, ignoring unknown names and keeping new ones", () => {
  const keys = (layout?: unknown) => arrange(tableColumns(), cleanLayouts({ s: layout }).s).columns.map(({ key }) => key);
  assert.deepEqual(keys(), ["symbol", "name", "sector", "price", "market_cap", "pe_ratio", "dividend_yield", "eps",
    "revenue_growth", "net_margin", "debt_to_equity",
    "price_to_sales", "price_to_book", "return_on_equity", "quick_ratio", "payout_ratio", "dividend_growth"]);
  assert.deepEqual(keys({ order: ["pe_ratio", "gone", "name"], pinned: ["price", "symbol", "gone"] }),
    ["symbol", "price", "pe_ratio", "name", "sector", "market_cap", "dividend_yield", "eps",
      "revenue_growth", "net_margin", "debt_to_equity",
      "price_to_sales", "price_to_book", "return_on_equity", "quick_ratio", "payout_ratio", "dividend_growth"]);
  assert.equal(arrange(tableColumns(), { order: [], pinned: ["name", "sector", "price"] }).pinned, 2);
  assert.deepEqual(keys({ order: 3, pinned: null }), keys());
  assert.deepEqual(cleanLayouts("junk"), {});
});

test("exports company figures as plain numbers, with a loss kept and a missing value blank", () => {
  const columns = tableColumns().filter(({ key }) => ["symbol", "revenue_growth", "net_margin", "debt_to_equity"].includes(key));
  const row = { symbol: "AAA", revenue_growth: -12.5, net_margin: 0, debt_to_equity: null } as ScreenerRow;
  assert.equal(toCsv([row], columns), "Symbol,Sales growth (%),Profit margin (%),Debt to equity\r\nAAA,-12.5,0,\r\n");
});

test("change screens leave the company figures out", () => {
  const keys = tableColumns("Last close (USD)").map(({ key }) => key);
  for (const key of ["revenue_growth", "net_margin", "debt_to_equity"]) assert.ok(!keys.includes(key as never), key);
});

test("exports the value, quality and dividend figures as plain numbers, and leaves them off change screens", () => {
  const added = ["price_to_sales", "price_to_book", "return_on_equity", "quick_ratio", "payout_ratio", "dividend_growth"] as const;
  const columns = tableColumns().filter(({ key }) => key === "symbol" || (added as readonly string[]).includes(key));
  const row = { symbol: "AAA", price_to_sales: 1.5, price_to_book: null, return_on_equity: -12,
    quick_ratio: 0, payout_ratio: 250.5, dividend_growth: -3 } as ScreenerRow;
  assert.equal(toCsv([row], columns).split("\r\n")[1], "AAA,1.5,,-12,0,250.5,-3");
  const changed = tableColumns("Last close (USD)").map(({ key }) => key);
  for (const key of added) assert.ok(!changed.includes(key as never), key);
});
