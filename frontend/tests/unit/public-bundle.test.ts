import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { findLeaks, PRIVATE_ONLY } from "../../scripts/check-public-bundle.mjs";

function build(js: string) {
  const root = mkdtempSync(join(tmpdir(), "bundle-"));
  mkdirSync(join(root, "assets"));
  writeFileSync(join(root, "index.html"), "<html></html>");
  writeFileSync(join(root, "assets", "index.js"), js);
  return root;
}

test("a build with only public code passes", () => {
  assert.deepEqual(findLeaks(build("console.log('Watch', 'My watchlist')")), []);
});

test("each private-only term is caught, whatever its case", () => {
  for (const term of PRIVATE_ONLY) {
    const leaks = findLeaks(build(`x="${term.toUpperCase()}"`));
    assert.ok(leaks.some((leak) => leak.endsWith(`: ${term}`)), term);
  }
});
