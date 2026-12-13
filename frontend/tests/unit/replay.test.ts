import assert from "node:assert/strict";
import test from "node:test";
import { buildPrivateData } from "../../src/features/private/data.ts";
import { describeFreshness, easternInstant } from "../../src/features/private/market.ts";
import { replayViews, SESSION } from "../../src/replay/day.ts";

function at(hour: number, minute: number) {
  const now = easternInstant(SESSION, hour, minute);
  const views = replayViews(now);
  const data = buildPrivateData(views.latest_private_snapshot[0], views.private_reference, views.private_collector_days);
  return { data, ...describeFreshness(now, data.snapshot, data.days) };
}

test("the replay day passes the page's own validation at every minute", () => {
  for (let minutes = 9 * 60; minutes <= 17 * 60; minutes += 1) at(Math.floor(minutes / 60), minutes % 60);
});

test("the replay day shows previous-session, live, stale and closed states", () => {
  assert.equal(at(9, 31).previousSession, true);
  assert.equal(at(10, 0).message, "Live session: snapshots every 5 minutes.");
  assert.deepEqual([at(11, 30).stale, at(11, 30).message], [true, "Data is stale. Latest snapshot is 35 minutes old."]);
  assert.equal(at(11, 50).stale, false);
  assert.match(at(16, 5).message, /market closed/);
});

test("replay prices move between sweeps and include a missing and an older bar", () => {
  const [early, late] = [at(10, 0).data.rows, at(12, 0).data.rows];
  assert.notEqual(early[0].price, late[0].price);
  assert.equal(early.filter((row) => row.price === null).length, 1);
  assert.ok(early.some((row) => row.older_bar));
  // Like a real published sweep: at least 95% of prices are fresh.
  const views = replayViews(easternInstant(SESSION, 10, 0));
  const [{ fresh, symbol_count }] = views.latest_private_snapshot;
  assert.ok(fresh / symbol_count >= 0.95);
});
