import assert from "node:assert/strict";
import test from "node:test";
import { againstSector } from "../../src/features/private/againstSector.ts";
import type { Baselines } from "../../src/features/private/changes.ts";

const snapshot = { session_date: "2026-12-11", cutoff: "2026-12-11T16:00:00Z" } as never;
const row = (symbol: string, sector: string, price: number) =>
  ({ symbol, name: symbol, sector, price, market_cap: null, pe_ratio: null });
const baselines = (symbols: string[], session_date = "2026-12-10", cutoff = "2026-12-10T20:55:00Z") => ({
  close: {
    session_date, cutoff,
    prices: new Map(symbols.map((symbol) => [symbol, 100])),
    barEnds: new Map(symbols.map((symbol) => [symbol, Date.parse(cutoff)])),
  },
}) as unknown as Baselines;

test("lists only real moves against the sector, furthest apart first", () => {
  const rows = [
    // Sector median -1%.
    row("UP", "A", 100.5), row("BIG", "A", 103), row("TINY", "A", 100.4), row("A1", "A", 99), row("A2", "A", 99),
    row("A3", "A", 98), row("A4", "A", 97),
    // Sector median +1%.
    row("DOWN", "B", 98), row("B1", "B", 101), row("B2", "B", 101),
    // Sector median -0.4%, under the minimum.
    row("FLAT", "C", 102), row("C1", "C", 99.6), row("C2", "C", 99.6),
  ];
  const found = againstSector(rows, baselines(rows.map((item) => item.symbol)), snapshot);
  assert.ok("up" in found);
  assert.deepEqual(found.up.stocks.map((item) => item.row.symbol), ["BIG", "UP"]);
  assert.deepEqual(found.down.stocks.map((item) => item.row.symbol), ["DOWN"]);
  assert.equal(found.up.total, 2);
});

test("gives a reason instead of an empty list", () => {
  const rows = [row("A", "X", 101)];
  for (const given of [
    undefined, null, {} as Baselines,
    baselines(["A"], "2026-12-09", "2026-12-09T20:55:00Z"), baselines([]),
  ]) {
    assert.ok("reason" in againstSector(rows, given, snapshot));
  }
});
