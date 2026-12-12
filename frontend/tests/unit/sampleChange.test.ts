import assert from "node:assert/strict";
import { test } from "node:test";
import { withSampleChange } from "../../src/features/screener/sampleChange.ts";

const rows = Array.from({ length: 60 }, (_, index) => ({
  symbol: `T${index}`, name: "Test", sector: "Utilities", price: 100, market_cap: null, pe_ratio: null,
}));

test("sample change matches its comparison price and leaves some without one", () => {
  const changed = withSampleChange(rows, "movers");
  for (const row of changed) {
    if (row.baseline_price == null) assert.equal(row.change_pct, null);
    else assert.ok(Math.abs((row.price! / row.baseline_price - 1) * 100 - row.change_pct!) < 0.01);
  }
  assert.ok(changed.some((row) => row.change_pct === null));
  assert.ok(changed.some((row) => row.change_pct! > 0) && changed.some((row) => row.change_pct! < 0));
});
