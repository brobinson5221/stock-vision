import assert from "node:assert/strict";
import test from "node:test";
import { findHourMoves, readHourBaseline } from "../../src/features/private/hour.ts";

const snapshot = { session_date: "2026-12-11", cutoff: "2026-12-11T17:00:00Z" };
const row = (symbol: string, price: number | null, older_bar = false) =>
  ({ symbol, name: symbol, sector: "X", price, market_cap: null, pe_ratio: null, older_bar });
const at = (symbol: string, close: number | null, bar_end = "2026-12-11T16:00:00Z") => ({ symbol, close, bar_end });
const read = (rows: unknown[] | null, cutoff: string | null = "2026-12-11T16:00:00Z") =>
  readHourBaseline({ latest_cutoff: snapshot.cutoff, cutoff, rows })!;

test("ranks by the size of the move and leaves out stocks without a price at both times", () => {
  const found = findHourMoves(
    [row("UP", 11), row("DOWN", 8), row("FLAT", 5), row("OLDSTART", 9), row("OLDNOW", 9, true), row("NEW", 3)],
    snapshot,
    read([at("UP", 10), at("DOWN", 10), at("FLAT", 5), at("OLDSTART", 10, "2026-12-11T15:50:00Z"), at("OLDNOW", 10)]),
  );
  assert.ok("stocks" in found);
  assert.deepEqual(found.stocks.map((item) => item.symbol), ["DOWN", "UP"]);
  assert.equal(found.total, 2);
  assert.equal(found.left, 3);
  assert.equal(found.from, "2026-12-11T16:00:00Z");
});

test("gives a reason instead of an empty list", () => {
  assert.ok("reason" in findHourMoves([row("A", 10)], snapshot, read(null, null)));
  assert.ok("reason" in findHourMoves([row("A", 10)], snapshot, read([at("B", 10)])));
});

test("rejects an unexpected answer", () => {
  assert.equal(readHourBaseline(null), null);
  assert.equal(read("no" as unknown as unknown[]), null);
});
