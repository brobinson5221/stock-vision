import assert from "node:assert/strict";
import { test } from "node:test";
import { formatVolume, readVolume } from "../../src/features/private/volume.ts";

const row = { session_date: "2026-12-11", cutoff: "2026-12-11T16:00:00+00:00", volumes: { AAPL: 1234567, MSFT: 0 } };

test("returns the totals only for the shown sweep", () => {
  const volumes = readVolume([row], "2026-12-11T16:00:00Z");
  assert.equal(volumes?.get("AAPL"), 1234567);
  assert.equal(volumes?.get("MSFT"), 0);
  assert.equal(readVolume([row], "2026-12-11T16:05:00Z")?.size, 0);
  assert.equal(readVolume([], "2026-12-11T16:00:00Z")?.size, 0);
});

test("rejects anything unexpected", () => {
  for (const bad of [null, [{ ...row, volumes: null }], [{ ...row, volumes: { AAPL: -1 } }], [{ ...row, volumes: { AAPL: "1" } }]]) {
    assert.equal(readVolume(bad, "2026-12-11T16:00:00Z"), null);
  }
});

test("shortens large counts", () => {
  assert.equal(formatVolume(1234567), "1.2M");
  assert.equal(formatVolume(950), "950");
});
