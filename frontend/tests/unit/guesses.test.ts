import assert from "node:assert/strict";
import { test } from "node:test";
import { addGuess, cleanGuesses, GUESS_LIMIT, nextSession, score, settle } from "../../src/features/private/guesses.ts";

const day = (session_date: string, time: string, price: number) => ({
  session_date, cutoff: `${session_date}T${time}Z`, closes: new Map([["AAA", price]]),
});
// Friday 11 and Monday 14 December 2026; the market closes at 21:00 UTC.
const days = [day("2026-12-11", "21:00:00", 100), day("2026-12-14", "21:00:00", 102)];
const after = Date.parse("2026-12-14T22:00:00Z");

test("takes picks only for a session that has not opened", () => {
  assert.equal(nextSession(Date.parse("2026-12-11T14:29:00Z"))?.date, "2026-12-11");
  assert.equal(nextSession(Date.parse("2026-12-11T14:30:00Z"))?.date, "2026-12-14");
  assert.equal(nextSession(Date.parse("2029-01-02T12:00:00Z")), undefined);
});

test("scores a pick from the two closing prices", () => {
  const picks = { "AAA 2026-12-14": { up: true } };
  const settled = settle(picks, days, after);
  assert.ok(Math.abs(settled["AAA 2026-12-14"].change! - 0.02) < 1e-9);
  assert.deepEqual(score(settled), { right: 1, counted: 1, flat: 0 });
  assert.deepEqual(score({ a: { up: false, change: 0.1 }, b: { up: true, change: 0 } }), { right: 0, counted: 1, flat: 1 });
});

test("waits for a finished session with both closing prices", () => {
  const picks = { "AAA 2026-12-14": { up: true } };
  // Still open when the prices were read, even with a sweep from the last five minutes.
  assert.equal(settle(picks, days, Date.parse("2026-12-14T21:05:00Z")), picks);
  // Collection stopped early on either day.
  assert.equal(settle(picks, [days[0], day("2026-12-14", "18:00:00", 102)], after), picks);
  assert.equal(settle(picks, [day("2026-12-11", "18:00:00", 100), days[1]], after), picks);
  assert.equal(settle(picks, [days[1]], after), picks);
});

test("drops damaged picks and the oldest over the limit", () => {
  assert.deepEqual(cleanGuesses({ "AAA 2026-12-14": { up: true, change: "1" }, junk: { up: true }, "B 2026-12-14": {} }),
    { "AAA 2026-12-14": { up: true } });
  let picks = Object.fromEntries(Array.from({ length: GUESS_LIMIT }, (_, i) => [`A${i} 2026-12-14`, { up: true }]));
  picks = addGuess({ ...picks }, "NEW", "2026-12-15", false);
  assert.equal(Object.keys(picks).length, GUESS_LIMIT);
  assert.ok(picks["NEW 2026-12-15"]);
});
