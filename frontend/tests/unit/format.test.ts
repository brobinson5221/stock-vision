import assert from "node:assert/strict";
import { test } from "node:test";
import { percent, tone, usd } from "../../src/features/screener/format.ts";

test("writes dollars to the cent", () => {
  assert.deepEqual([usd.format(0), usd.format(1234.5), usd.format(-2)], ["$0.00", "$1,234.50", "-$2.00"]);
});

test("signs every change but zero", () => {
  assert.deepEqual([0.05, -0.05, 0, 0.000001].map((value) => percent.format(value)),
    ["+5.00%", "-5.00%", "0.00%", "0.00%"]);
});

test("colours gains and losses, and leaves no change plain", () => {
  assert.deepEqual([1, -1, 0].map(tone), ["gain", "loss", ""]);
});
