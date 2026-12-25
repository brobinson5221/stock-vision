import assert from "node:assert/strict";
import test from "node:test";
import { readBaselines } from "../../src/features/private/changes.ts";
import { rankSector } from "../../src/features/private/sectorRanking.ts";

const snapshot = { session_date: "2026-12-11" } as Parameters<typeof rankSector>[3];
const row = (symbol: string, sector: string, price: number | null, older_bar = false) =>
  ({ symbol, name: symbol, sector, price, older_bar }) as Parameters<typeof rankSector>[0][number];
const CLOSE = "2026-12-10T20:55:00Z";
const baselines = readBaselines([{ screen: "close", session_date: "2026-12-10", cutoff: CLOSE,
  rows: ["A", "B", "C", "OLD", "X"].map((symbol) => ({ symbol, close: 100, bar_end: CLOSE })) }]);

test("ranks one sector against its median, with uncomparable stocks last", () => {
  const rows = [row("A", "Energy", 99), row("OLD", "Energy", 150, true), row("B", "Energy", 104),
    row("C", "Energy", 101), row("X", "Utilities", 110)];
  const { median, stocks } = rankSector(rows, "Energy", baselines, snapshot);
  const round = (value: number | undefined) => value === undefined ? value : Math.round(value * 100) / 100;
  assert.equal(round(median), 1);
  assert.deepEqual(stocks.map((s) => [s.row.symbol, round(s.change), round(s.gap)]),
    [["B", 4, 3], ["C", 1, 0], ["A", -1, -2], ["OLD", undefined, undefined]]);
});

test("gives no typical move when most of the sector has no price", () => {
  const rows = [row("A", "Energy", 102), row("B", "Energy", null), row("C", "Energy", null)];
  const { close, median, stocks } = rankSector(rows, "Energy", baselines, snapshot);
  assert.equal(close?.session_date, "2026-12-10");
  assert.equal(median, undefined);
  assert.equal(stocks[0].gap, undefined);
  assert.ok(Math.abs(stocks[0].change! - 2) < 1e-9);
});
