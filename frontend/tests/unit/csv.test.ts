import assert from "node:assert/strict";
import { test } from "node:test";
import type { ScreenerRow } from "../../src/features/screener/browse.ts";
import { EXPORT_LIMIT, fetchAllRows, toCsv } from "../../src/features/screener/csv.ts";

const row = (symbol: string, extra: Partial<ScreenerRow> = {}): ScreenerRow =>
  ({ symbol, name: "Synthetic Co", sector: "Technology", price: 12.5, market_cap: null, pe_ratio: -3, ...extra });

test("writes raw numbers, blanks, quotes, and defuses formulas", () => {
  const csv = toCsv([row("TESTA", { name: 'Comma, "quote" Co', sector: "=1+1" })]);
  assert.equal(csv, "Symbol,Company,Sector,Price (USD),Market cap (USD),P/E ratio\r\n" +
    'TESTA,"Comma, ""quote"" Co",\'=1+1,12.5,,-3\r\n');
});

test("a change screen has its own columns, and bar times are added when present", () => {
  const csv = toCsv([row("TESTA", { change_pct: -1.5, baseline_price: 13, bar_end: "2026-01-02T15:00:00Z" })], "Before");
  assert.equal(csv, "Symbol,Change (%),Company,Price (USD),Before,Sector,Bar ended\r\n" +
    "TESTA,-1.5,Synthetic Co,12.5,13,Technology,2026-01-02T15:00:00Z\r\n");
});

test("adds extra columns that have text, such as the watchlist group, but not button columns", () => {
  const csv = toCsv([row("TESTA")], undefined, [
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
