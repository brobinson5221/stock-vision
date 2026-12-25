import assert from "node:assert/strict";
import test from "node:test";
import type { Day } from "../../src/features/private/backtest.ts";
import { findDayAfter } from "../../src/features/private/dayAfter.ts";

const row = (symbol: string, price: number | null) =>
  ({ symbol, name: symbol, sector: "X", price, market_cap: null, pe_ratio: null });
const day = (session_date: string, closes: Record<string, number>, cutoff = `${session_date}T21:00:00Z`): Day =>
  ({ session_date, cutoff, closes: new Map(Object.entries(closes)) });

// Monday 14 December 2026: the two sessions before it are Friday the 11th and Thursday the 10th.
const thursday = day("2026-12-10", { UP: 100, DOWN: 50, FLAT: 10, NEW: 5 });
const friday = day("2026-12-11", { UP: 110, DOWN: 40, FLAT: 10 });

test("ranks Friday's moves on a Monday and follows them since", () => {
  const found = findDayAfter(
    [row("UP", 99), row("DOWN", 44), row("FLAT", 11), row("NEW", 6)], [thursday, friday], "2026-12-14",
  );
  assert.ok("up" in found);
  assert.deepEqual([found.from.session_date, found.to.session_date], ["2026-12-10", "2026-12-11"]);
  assert.deepEqual(found.up.map(({ symbol, move, since }) => [symbol, move, since]), [["UP", 0.1, -0.1]]);
  assert.deepEqual(found.down.map(({ symbol, move, since }) => [symbol, move, since]), [["DOWN", -0.2, 0.1]]);
});

test("skips a holiday", () => {
  // 25 December is a holiday, so the sessions before Monday the 28th are the 24th and 23rd.
  const found = findDayAfter(
    [row("A", 3)], [day("2026-12-23", { A: 1 }), day("2026-12-24", { A: 2 }, "2026-12-24T18:00:00Z")], "2026-12-28",
  );
  assert.ok("up" in found);
  assert.equal(found.to.session_date, "2026-12-24");
});

test("keeps the 20 biggest", () => {
  const names = Array.from({ length: 30 }, (_, index) => `S${index}`);
  const closes = (price: number) => Object.fromEntries(names.map((name) => [name, price]));
  const found = findDayAfter(
    names.map((name) => row(name, 12)), [day("2026-12-10", closes(10)), day("2026-12-11", closes(11))], "2026-12-14",
  );
  assert.ok("up" in found);
  assert.equal(found.up.length, 20);
});

test("gives a reason instead of comparing the wrong days", () => {
  const rows = [row("UP", 99)];
  for (const days of [
    [friday], [thursday],
    [day("2026-12-09", { UP: 100 }), friday],
    [thursday, day("2026-12-11", { UP: 110 }, "2026-12-11T17:00:00Z")],
    [thursday, day("2026-12-11", { OTHER: 1 })],
  ]) {
    assert.ok("reason" in findDayAfter(rows, days, "2026-12-14"));
  }
});
