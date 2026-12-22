import assert from "node:assert/strict";
import test from "node:test";
import { baselineFor, readBaselines, withChange } from "../../src/features/private/changes.ts";

const view = (screen: string, session_date: string) => ({
  screen, session_date, cutoff: `${session_date}T14:35:00Z`,
  rows: [{ symbol: "AAA", close: 100 }, { symbol: "BBB", close: null }],
});
const snapshot = { session_date: "2026-12-11" } as Parameters<typeof baselineFor>[2];
const row = (symbol: string, price: number | null) =>
  ({ symbol, name: symbol, sector: "x", price, market_cap: null, pe_ratio: null });

test("a change needs both prices", () => {
  const baselines = readBaselines([view("movers", "2026-12-11")]);
  const rows = withChange([row("AAA", 90), row("BBB", 5), row("AAA", null)], baselineFor(baselines, "movers", snapshot));
  assert.deepEqual(rows.map((item) => item.change_pct), [-10, null, null]);
});

test("a baseline from the wrong session is not used", () => {
  const ahead = readBaselines([view("movers", "2026-12-14"), view("close", "2026-12-11")]);
  assert.equal(baselineFor(ahead, "movers", snapshot), undefined);
  assert.equal(baselineFor(ahead, "close", snapshot), undefined);
  assert.ok(baselineFor(readBaselines([view("close", "2026-12-10")]), "close", snapshot));
});

test("unexpected data hides the comparisons", () => {
  assert.equal(readBaselines([{ screen: "other" }]), null);
  assert.equal(readBaselines({}), null);
});
