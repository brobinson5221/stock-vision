import assert from "node:assert/strict";
import { test } from "node:test";
import type { StockQuery } from "../../src/features/screener/api";
import {
  applyFilter, cleanFilters, FILTER_LIMIT, saveFilter, type SavedFilter,
} from "../../src/features/screener/filters.ts";

const entry = (name: string, changes: Partial<SavedFilter> = {}): SavedFilter =>
  ({ name, q: "", sector: "", ranges: {}, sortBy: "symbol", sortDir: "asc", ...changes });

test("cleans damaged saved filters", () => {
  assert.deepEqual(cleanFilters("junk"), []);
  assert.deepEqual(cleanFilters([null, { name: "  " }, {
    name: " a ", q: 3, ranges: { min_price: "5", other: "1", max_price: 2 }, sortBy: "bad", sortDir: "up",
  }]), [entry("a", { ranges: { min_price: "5" } })]);
});

test("replaces the same name and stops at the limit", () => {
  const full = Array.from({ length: FILTER_LIMIT }, (_, index) => entry(`n${index}`));
  assert.equal(saveFilter(full, entry("new")).length, FILTER_LIMIT);
  assert.equal(saveFilter(full, entry("new")).some(({ name }) => name === "new"), false);
  assert.equal(saveFilter(full, entry("n0", { q: "x" }))[0].q, "x");
});

test("keeps a sort by the 52-week high", () => {
  assert.equal(cleanFilters([entry("a", { sortBy: "from_high_pct" })])[0].sortBy, "from_high_pct");
});

test("applies by the rules of the screen", () => {
  const query = { ...entry(""), limit: 50, offset: 100 } as StockQuery;
  const saved = entry("a", { ranges: { min_price: "1", min_market_cap: "2" }, sortBy: "market_cap", sortDir: "desc" });
  const columns = [{ key: "symbol" }, { key: "price" }, { key: "change_pct" }];
  const changed = applyFilter(query, saved, {
    columns, changeScreen: true, fallback: { sortBy: "change_pct", sortDir: "desc" },
  });
  assert.deepEqual([changed.ranges, changed.sortBy, changed.offset], [{ min_price: "1" }, "change_pct", 0]);
  const standard = applyFilter(query, entry("b", { sortBy: "change_pct", sortDir: "desc" }), {
    columns: [{ key: "symbol" }, { key: "market_cap" }], changeScreen: false,
  });
  assert.deepEqual([standard.sortBy, standard.sortDir], ["symbol", "asc"]);
});

test("a saved filter keeps a sort by a company figure", () => {
  for (const sortBy of ["revenue_growth", "net_margin", "debt_to_equity",
    "price_to_sales", "price_to_book", "return_on_equity", "quick_ratio", "payout_ratio", "dividend_growth"] as const) {
    assert.equal(cleanFilters([entry("a", { sortBy })])[0].sortBy, sortBy);
  }
});
