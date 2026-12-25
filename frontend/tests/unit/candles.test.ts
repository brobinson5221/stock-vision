import assert from "node:assert/strict";
import { test } from "node:test";
import { readCandles, shapes } from "../../src/features/private/candleMath.ts";

const row = { session_date: "2026-12-11", slot: 0, starts_at: "2026-12-11T14:30:00+00:00", open: 10, high: 12, low: 9, close: 11 };

test("reads candle rows in time order and refuses anything unexpected", () => {
  const read = readCandles([{ ...row, slot: 1 }, row]);
  assert.deepEqual(read?.map((candle) => candle.slot), [0, 1]);
  assert.equal(readCandles(null), null);
  assert.equal(readCandles([{ ...row, open: "10" }]), null);
  assert.equal(readCandles([{ ...row, slot: -1 }]), null);
  assert.equal(readCandles([{ ...row, starts_at: "x" }]), null);
});

test("places candles by half hour and tells rises, falls and no change apart", () => {
  const candles = readCandles([row, { ...row, slot: 2, open: 11, close: 10 }, { ...row, slot: 12, open: 10, close: 10 }]);
  const drawn = shapes(candles!, 130, 34);
  assert.deepEqual(drawn.map((shape) => shape.way), ["rose", "fell", "flat"]);
  assert.deepEqual(drawn.map((shape) => shape.x), [5, 25, 125]);
  assert.equal(drawn[0].wickTop, 2);
  assert.equal(drawn[0].wickBottom, 32);
  assert.equal(drawn[2].body, 1);
  assert.deepEqual(shapes([], 130, 34), []);
});
