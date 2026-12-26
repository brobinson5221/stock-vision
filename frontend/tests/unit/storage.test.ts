import assert from "node:assert/strict";
import { test } from "node:test";
import { describeStorage } from "../../src/features/private/storage.ts";

const MB = 1024 * 1024;

test("levels off at 63 kept sessions rather than filling", () => {
  const early = describeStorage({ bytes: 60 * MB, snapshot_bytes: 3 * MB, sessions: 3 });
  assert.match(early!.text, /60 MB of the free 500 MB.*level off near 120 MB/);
  assert.equal(early!.warn, false);
  assert.match(describeStorage({ bytes: 120 * MB, snapshot_bytes: 70 * MB, sessions: 70 })!.text, /near 120 MB/);
});

test("says when it would fill, warns, and hides bad rows", () => {
  const heavy = describeStorage({ bytes: 200 * MB, snapshot_bytes: 100 * MB, sessions: 10 });
  assert.match(heavy!.text, /about 30 more trading sessions/);
  assert.equal(heavy!.warn, true);
  assert.match(describeStorage({ bytes: 510 * MB, snapshot_bytes: 0, sessions: 0 })!.text, /over the limit/);
  assert.doesNotMatch(describeStorage({ bytes: 40 * MB, snapshot_bytes: 0, sessions: 0 })!.text, /level off/);
  assert.equal(describeStorage(null), null);
  assert.equal(describeStorage({ bytes: "1" }), null);
});
