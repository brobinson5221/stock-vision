import assert from "node:assert/strict";
import { test } from "node:test";
import { describeMarket, easternInstant } from "../../src/features/private/market.ts";

const at = (date: string, hour: number, minute: number) => easternInstant(date, hour, minute);
// Node may put a narrow space before AM/PM.
const read = (now: number, zone = "America/Phoenix") => describeMarket(now, zone)?.replace(/\s/g, " ");

test("open, with the time left", () => {
  assert.equal(read(at("2026-12-11", 13, 55)), "Market open. Closes in 2 h 5 min (Fri, 2:00 PM MST).");
  assert.equal(read(at("2026-12-11", 15, 59) + 30_000), "Market open. Closes in 1 min (Fri, 2:00 PM MST).");
});

test("an early close is said while open and before the open", () => {
  assert.equal(read(at("2026-12-24", 12, 0)), "Market open, closing early. Closes in 1 h 0 min (Thu, 11:00 AM MST).");
  assert.equal(read(at("2026-12-24", 9, 0)),
    "Market closed. Opens in 30 min (Thu, 7:30 AM MST). It closes early (Thu, 11:00 AM MST).");
});

test("closed skips weekends and holidays, from the close itself on", () => {
  assert.equal(read(at("2026-12-11", 16, 0)), "Market closed. Opens in 2 d 17 h (Mon, 7:30 AM MST).");
  // Christmas 2026 is a Friday holiday.
  assert.equal(read(at("2026-12-24", 13, 0)), "Market closed. Opens in 3 d 20 h (Mon, 7:30 AM MST).");
});

test("Arizona times move when New York changes its clocks", () => {
  // Clocks go forward on March 8, 2026 and back on November 1, 2026.
  assert.match(read(at("2026-03-06", 12, 0))!, /Fri, 2:00 PM MST/);
  assert.equal(read(at("2026-03-06", 16, 0)), "Market closed. Opens in 2 d 16 h (Mon, 6:30 AM MST).");
  assert.equal(read(at("2026-10-30", 16, 0)), "Market closed. Opens in 2 d 18 h (Mon, 7:30 AM MST).");
  assert.match(read(at("2026-07-01", 12, 0), "Europe/London")!, /Wed, 9:00 PM GMT\+1/);
});

test("says nothing past the calendar's years", () => {
  assert.equal(describeMarket(at("2029-01-02", 12, 0)), null);
});
