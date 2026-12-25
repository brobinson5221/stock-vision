import assert from "node:assert/strict";
import { test } from "node:test";
import { chart, readCandles } from "../../src/features/private/candleMath.ts";

const row = { session_date: "2026-12-11", slot: 0, starts_at: "2026-12-11T14:30:00+00:00", open: 10, high: 12, low: 9, close: 11 };

test("reads candle rows in time order and refuses anything unexpected", () => {
  const read = readCandles([{ ...row, slot: 1 }, row]);
  assert.deepEqual(read?.map((candle) => candle.slot), [0, 1]);
  assert.equal(readCandles(null), null);
  assert.equal(readCandles([{ ...row, open: "10" }]), null);
  assert.equal(readCandles([{ ...row, slot: -1 }]), null);
  assert.equal(readCandles([{ ...row, starts_at: "x" }]), null);
});

test("places candles by half hour on a scale of round prices", () => {
  const candles = readCandles([row, { ...row, slot: 2, open: 11, close: 10 }, { ...row, slot: 12, open: 10, close: 10 }]);
  const { drawn, ticks, slots } = chart(candles!, 130, 116);
  assert.equal(slots, 13);
  assert.deepEqual(drawn.map((shape) => shape.way), ["rose", "fell", "flat"]);
  assert.deepEqual(drawn.map((shape) => shape.x), [5, 25, 125]);
  assert.deepEqual(ticks, [{ value: 9, y: 108 }, { value: 10, y: 74.7 }, { value: 11, y: 41.3 }, { value: 12, y: 8 }]);
  assert.equal(drawn[0].wickTop, 8);
  assert.equal(drawn[0].wickBottom, 108);
  assert.equal(drawn[2].body, 2);
  // A session where the price never moved still gets a scale.
  const still = chart(readCandles([{ ...row, high: 10, low: 10, close: 10 }])!, 130, 116);
  assert.ok(still.ticks.length >= 2 && Number.isFinite(still.drawn[0].top));
  assert.deepEqual(chart([], 130, 116).drawn, []);
});
