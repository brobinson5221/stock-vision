import assert from "node:assert/strict";
import test from "node:test";
import { buildPrivateData } from "../../src/features/private/data.ts";
import { findSurges } from "../../src/features/private/surge.ts";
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

test("the replay day has two stocks trading far more than usual", () => {
  const views = replayViews(easternInstant(SESSION, 12, 0));
  const { data } = at(12, 0);
  const newest = views.private_volume_marks[0];
  const found = findSurges(data.rows, views.private_volume_marks.filter((mark) => mark.mark === newest.mark), SESSION);
  assert.ok("surges" in found);
  assert.deepEqual(found.surges.map(({ row }) => row.symbol), ["SYN33", "SYN04"]);
});

test("the replay outage leaves no volume totals for the sweeps it skipped", () => {
  const marks = replayViews(easternInstant(SESSION, 11, 50)).private_volume_marks;
  assert.equal(marks[0].session_date, SESSION);
  assert.equal(marks[0].mark, "10:30:00");
});
