import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addGuess, cleanGuesses, GUESS_LIMIT, GUESSES_KEY, nextSession, score, settle,
} from "../../src/features/private/guesses.ts";
import { previousSession } from "../../src/features/private/market.ts";
import { BACKUP_SIZE_LIMIT, makeBackup, restoreBackup } from "../../src/features/screener/backup.ts";

const day = (session_date: string, time: string, price: number) => ({
  session_date, cutoff: `${session_date}T${time}Z`, closes: new Map([["AAA", price]]),
});
// Friday 11 and Monday 14 December 2026; the market closes at 21:00 UTC.
const days = [day("2026-12-11", "21:00:00", 100), day("2026-12-14", "21:00:00", 102)];
const after = Date.parse("2026-12-14T22:00:00Z");
const noSplits = { fetched_at: "2026-12-14T21:30:00Z", rows: [] };
const listed = new Set(["AAA"]);

test("takes picks only for a session that has not opened", () => {
  assert.equal(nextSession(Date.parse("2026-12-11T14:29:00Z"))?.date, "2026-12-11");
  assert.equal(nextSession(Date.parse("2026-12-11T14:30:00Z"))?.date, "2026-12-14");
  assert.equal(nextSession(Date.parse("2029-01-02T12:00:00Z")), undefined);
});

test("scores a pick from the two closing prices", () => {
  const picks = { "AAA 2026-12-14": { up: true } };
  const settled = settle(picks, days, after, noSplits, listed);
  assert.ok(Math.abs(settled["AAA 2026-12-14"].change! - 0.02) < 1e-9);
  assert.deepEqual(score(settled), { right: 1, counted: 1, flat: 0 });
  assert.deepEqual(score({ a: { up: false, change: 0.1 }, b: { up: true, change: 0 } }), { right: 0, counted: 1, flat: 1 });
});

test("waits for a finished session with both closing prices", () => {
  const picks = { "AAA 2026-12-14": { up: true } };
  // Still open when the prices were read, even with a sweep from the last five minutes.
  assert.equal(settle(picks, days, Date.parse("2026-12-14T21:05:00Z"), noSplits, listed), picks);
  // Collection stopped early on either day.
  assert.equal(settle(picks, [days[0], day("2026-12-14", "18:00:00", 102)], after, noSplits, listed), picks);
  assert.equal(settle(picks, [day("2026-12-11", "18:00:00", 100), days[1]], after, noSplits, listed), picks);
  assert.equal(settle(picks, [days[1]], after, noSplits, listed), picks);
});

test("drops damaged picks and the oldest over the limit", () => {
  assert.deepEqual(cleanGuesses({ "AAA 2026-12-14": { up: true, change: "1" }, junk: { up: true }, "B 2026-12-14": {} }),
    { "AAA 2026-12-14": { up: true } });
  let picks = Object.fromEntries(Array.from({ length: GUESS_LIMIT }, (_, i) => [`A${i} 2026-12-14`, { up: true }]));
  picks = addGuess({ ...picks }, "NEW", "2026-12-15", false);
  assert.equal(Object.keys(picks).length, GUESS_LIMIT);
  assert.ok(picks["NEW 2026-12-15"]);
});

test("every hour of two years points at a session that has not opened, right after a finished-or-earlier one", () => {
  // Crosses weekends, holidays, early closes, both clock changes and the new year.
  for (let now = Date.parse("2026-01-05T00:00:00Z"); now < Date.parse("2028-01-01T00:00:00Z"); now += 3_600_000) {
    const target = nextSession(now)!;
    assert.ok(target.open > now, new Date(now).toISOString());
    const before = previousSession(target.date)!;
    assert.ok(before.close < target.open);
    // No session between now and the target was skipped.
    assert.ok(before.open <= now, new Date(now).toISOString());
  }
});

test("settles an early close and across the new year", () => {
  // Nov 27, 2026 closes at 1:00 PM ET; Nov 26 is a holiday.
  const early = [day("2026-11-25", "21:00:00", 100), day("2026-11-27", "18:00:00", 90)];
  const pick = { "AAA 2026-11-27": { up: false } };
  assert.equal(settle(pick, early, Date.parse("2026-11-27T18:05:00Z"), noSplits, listed), pick);
  assert.deepEqual(score(settle(pick, early, Date.parse("2026-11-27T18:13:00Z"), noSplits, listed)), { right: 1, counted: 1, flat: 0 });
  const turn = [day("2026-12-31", "21:00:00", 100), day("2027-01-04", "21:00:00", 100)];
  assert.equal(settle({ "AAA 2027-01-04": { up: true } }, turn, Date.parse("2027-01-05T00:00:00Z"), noSplits, listed)["AAA 2027-01-04"].change, 0);
});

test("never rewrites a scored pick", () => {
  const scored = { "AAA 2026-12-14": { up: true, change: -0.5 } };
  assert.equal(addGuess(scored, "AAA", "2026-12-14", false), scored);
  assert.equal(settle(scored, days, after, noSplits, listed), scored);
});

test("random junk never throws and only usable picks survive", () => {
  let seed = 7;
  const random = (size: number) => (seed = (seed * 48271) % 2147483647) % size;
  const any = <T>(from: readonly T[]) => from[random(from.length)];
  const symbols = ["AAA", "BRK.B", "", "a", "__proto__", "constructor", "TOOLONGTICKER"];
  const dates = ["2026-12-14", "2026-12-13", "2026-02-31", "2026-13-01", "0000-00-00", "9999-12-31", "2019-05-05", "x", ""];
  const values = [true, false, null, undefined, 0, -1, NaN, Infinity, "0.1", "true", {}, []];
  for (let round = 0; round < 2000; round += 1) {
    const junk = Object.fromEntries(Array.from({ length: random(5) }, () =>
      [`${any(symbols)} ${any(dates)}`, any([{ up: any(values), change: any(values) }, { up: true }, ...values])]));
    const clean = cleanGuesses(any([junk, junk, ...values]));
    for (const id of Object.keys(clean)) assert.match(id.split(" ")[1], /^(2026-12-1[34]|9999-12-31|2019-05-05)$/);
    const settled = settle(clean, days, after, noSplits, listed);
    assert.deepEqual(cleanGuesses(JSON.parse(JSON.stringify(settled))), settled);
    assert.equal(settle(settled, days, after, noSplits, listed), settled);
    const { right, counted, flat } = score(settled);
    assert.ok(right <= counted && counted + flat <= Object.keys(settled).length);
  }
});

test("a full set of scored picks fits in a backup file and comes back", () => {
  const picks = Object.fromEntries(Array.from({ length: GUESS_LIMIT }, (_, i) =>
    [`ABCDE${String(i).padStart(4, "0")} 2026-12-14`, { up: i % 2 === 0, change: -0.012345678901234567 }]));
  const store = (entries: [string, string][]) => {
    const map = new Map(entries);
    return { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => void map.set(key, value) };
  };
  const { text } = makeBackup(store([[GUESSES_KEY, JSON.stringify(picks)]]));
  assert.ok(Buffer.byteLength(text) < BACKUP_SIZE_LIMIT / 2);
  const fresh = store([]);
  assert.equal(restoreBackup(fresh, text).ok, true);
  assert.deepEqual(JSON.parse(fresh.getItem(GUESSES_KEY)!), picks);
  // Restoring over a scored pick keeps what the browser has.
  const kept = store([[GUESSES_KEY, JSON.stringify({ "ABCDE0000 2026-12-14": { up: false, change: 1 } })]]);
  restoreBackup(kept, text);
  assert.deepEqual(JSON.parse(kept.getItem(GUESSES_KEY)!)["ABCDE0000 2026-12-14"], { up: false, change: 1 });
});

test("restates the earlier close for a split on the guessed session", () => {
  const picks = { "AAA 2026-12-14": { up: true } };
  const splits = { ...noSplits, rows: [{ symbol: "AAA", ex_date: "2026-12-14", old_rate: 1, new_rate: 2 }] };
  const split = [days[0], day("2026-12-14", "21:00:00", 51)];
  assert.ok(Math.abs(settle(picks, split, after, splits, listed)["AAA 2026-12-14"].change! - 0.02) < 1e-9);
});

test("leaves a pick waiting when the split list cannot vouch for it", () => {
  const picks = { "AAA 2026-12-14": { up: true } };
  // A stock no longer listed has no splits kept, and an old session is past the list's reach.
  assert.equal(settle(picks, days, after, noSplits, new Set()), picks);
  assert.equal(settle(picks, days, after, { fetched_at: "2027-03-20T00:00:00Z", rows: [] }, listed), picks);
});
