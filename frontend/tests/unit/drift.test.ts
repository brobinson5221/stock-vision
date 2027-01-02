import assert from "node:assert/strict";
import { test } from "node:test";
import { findDrifted, MIN_GAP, TIMES } from "../../src/features/private/drift.ts";
import { previousSession, sessionOn } from "../../src/features/private/market.ts";

// Made-up prices on real session dates.
function sessions(count: number) {
  const dates = ["2026-12-11"];
  while (dates.length < count) dates.unshift(previousSession(dates[0])!.date);
  return dates;
}
const closeOf = (date: string) => new Date((sessionOn(date) as { close: number }).close).toISOString();

type Move = (at: number) => number;
const wave: Move = (at) => Math.sin(at * 2.1) * 0.02;
const noise: Move = (at) => Math.cos(at * 3.3) * 0.002;
/** 61 days make 60 moves, so the recent ten are moves 51 to 60. */
const after = (daily: number): Move => (at) => (at > 50 ? daily : 0);
const add = (...moves: Move[]): Move => (at) => moves.reduce((sum, move) => sum + move(at), 0);
// Enough quiet stocks hold the middle still.
const quiet = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`Q${i}`, () => 0]));
const PAIR: Record<string, Move> = { AAA: wave, BBB: add(wave, noise, after(0.01)), ...quiet(5) };

function days(stocks: Record<string, Move> = PAIR, count = 61) {
  const prices = new Map(Object.keys(stocks).map((symbol) => [symbol, 100]));
  return sessions(count).map((session_date, at) => {
    if (at > 0) for (const [symbol, move] of Object.entries(stocks)) prices.set(symbol, prices.get(symbol)! * (1 + move(at)));
    return { session_date, cutoff: closeOf(session_date), closes: new Map(prices) };
  });
}
const LATER = Date.parse("2026-12-12T00:00:00Z");
const listed = (stocks: Record<string, Move> = PAIR) => new Set(Object.keys(stocks));
const split = (symbol: string, ex_date: string) =>
  ({ fetched_at: "2026-12-11T22:00:00Z", rows: [{ symbol, ex_date, old_rate: 1, new_rate: 2 }] });
function found(result: ReturnType<typeof findDrifted>) {
  assert.ok("pairs" in result, "reason" in result ? result.reason : "");
  return result;
}
function reason(result: ReturnType<typeof findDrifted>) {
  assert.ok("reason" in result, "expected a reason");
  return result.reason;
}
const drift = (stocks: Record<string, Move> = PAIR, all = days(stocks)) =>
  found(findDrifted(all, null, listed(stocks), LATER));

test("lists a pair that drifted, the better one first, with each change over the recent days", () => {
  const all = days();
  const result = drift(PAIR, all);
  assert.deepEqual([result.from, result.to], [all[50].session_date, "2026-12-11"]);
  assert.equal(result.pairs.length, 1);
  const [pair] = result.pairs;
  assert.deepEqual([pair.first, pair.second], ["BBB", "AAA"]);
  const change = (symbol: string) => all[60].closes.get(symbol)! / all[50].closes.get(symbol)! - 1;
  assert.equal(pair.firstChange, change("BBB"));
  assert.equal(pair.secondChange, change("AAA"));
  assert.ok(pair.likeness > 0.9 && pair.likeness <= 1);
  assert.ok(pair.firstChange - pair.secondChange - pair.usualGap >= TIMES * pair.swing);
  assert.ok(Math.abs(pair.usualGap) < 0.01);
});

test("finds the drift downwards too, and does not care which symbol sorts first", () => {
  const stocks = { AAA: wave, BBB: add(wave, noise, after(-0.01)), ...quiet(5) };
  assert.deepEqual(drift(stocks).pairs.map(({ first, second }) => [first, second]), [["AAA", "BBB"]]);
});

test("lists nothing for a pair still moving together", () => {
  const stocks = { AAA: wave, BBB: add(wave, noise), ...quiet(5) };
  assert.deepEqual(drift(stocks).pairs, []);
});

test("ignores a market-wide swing in the recent days", () => {
  const stocks = Object.fromEntries(Object.entries({ AAA: wave, BBB: add(wave, noise), ...quiet(5) })
    .map(([symbol, move]) => [symbol, add(move, after(0.02))]));
  assert.deepEqual(drift(stocks).pairs, []);
});

test("needs a gap of five points, however unusual", () => {
  const stocks = { AAA: wave, BBB: add(wave, noise, after(0.003)), ...quiet(5) };
  const all = days(stocks);
  const gap = all[60].closes.get("BBB")! / all[50].closes.get("BBB")! - all[60].closes.get("AAA")! / all[50].closes.get("AAA")!;
  assert.ok(gap > 0.02 && gap < MIN_GAP, String(gap));
  assert.deepEqual(drift(stocks, all).pairs, []);
});

test("needs a gap of twice what is usual for the pair, however wide", () => {
  const loose: Move = (at) => Math.cos(at * 3.3) * 0.014;
  const stocks = { AAA: wave, BBB: add(wave, loose, after(0.006)), ...quiet(5) };
  const all = days(stocks);
  const gap = all[60].closes.get("BBB")! / all[50].closes.get("BBB")! - all[60].closes.get("AAA")! / all[50].closes.get("AAA")!;
  assert.ok(gap > MIN_GAP && gap < 0.063, String(gap));
  assert.deepEqual(drift(stocks, all).pairs, []);
  // The same gap on a tight pair is listed.
  assert.equal(drift({ ...stocks, BBB: add(wave, noise, after(0.006)) }).pairs.length, 1);
});

test("leaves out two stocks that never moved together", () => {
  const other: Move = (at) => Math.cos(at * 0.9) * 0.02;
  // The gap is wide even for two unrelated stocks, so only the likeness rule can drop them.
  const stocks = { AAA: wave, BBB: add(other, after(0.025)), ...quiet(5) };
  assert.deepEqual(found(findDrifted(days(stocks), null, new Set(["AAA", "BBB"]), LATER)).pairs, []);
});

test("counts a likeness of 0.6 or more, and nothing weaker", () => {
  const other: Move = (at) => Math.cos(at * 0.9) * 0.02;
  // Mixing in an equal unrelated move leaves a likeness near 0.7; 1.73 times as much, near 0.5.
  const pair = (share: number) => ({ AAA: wave, BBB: add(wave, (at) => share * other(at), after(0.025)), ...quiet(5) });
  assert.equal(drift(pair(1)).pairs.length, 1);
  assert.deepEqual(drift(pair(1.73)).pairs, []);
});

test("needs the gap to be five points beyond the usual one", () => {
  // Usually 4 points ahead over ten days, now about 7.7: unusual, but not by enough.
  const lead: Move = (at) => (at > 50 ? 0.0075 : 0.004);
  assert.deepEqual(drift({ AAA: wave, BBB: add(wave, noise, lead), ...quiet(5) }).pairs, []);
});

test("puts the most unusual pair ahead of the widest one", () => {
  const other: Move = (at) => Math.sin(at * 0.35) * 0.02;
  const stocks = {
    AAA: wave, BBB: add(wave, (at) => 4 * noise(at), after(0.012)),
    CCC: other, DDD: add(other, noise, after(0.008)), ...quiet(8),
  };
  const { pairs } = drift(stocks);
  assert.deepEqual(pairs.map(({ first }) => first), ["DDD", "BBB"]);
  const gap = ({ firstChange, secondChange }: { firstChange: number; secondChange: number }) => firstChange - secondChange;
  assert.ok(gap(pairs[1]) > gap(pairs[0]));
});

test("shows each stock once", () => {
  const stocks = { AAA: wave, BBB: add(wave, noise, after(0.01)), CCC: wave, DDD: wave, ...quiet(6) };
  const { pairs } = drift(stocks);
  assert.deepEqual(pairs.map(({ first, second }) => [first, second]), [["BBB", "AAA"]]);
});

test("lists the ten most unusual pairs, most unusual first", () => {
  const stocks: Record<string, Move> = quiet(40);
  for (let i = 0; i < 12; i += 1) {
    const own: Move = (at) => Math.sin(at * (0.35 + i * 0.23) + i) * 0.02;
    stocks[`L${String(i).padStart(2, "0")}`] = own;
    stocks[`R${String(i).padStart(2, "0")}`] = add(own, noise, after(0.008 + i * 0.001));
  }
  const { pairs } = drift(stocks);
  assert.equal(pairs.length, 10);
  const unusual = pairs.map(({ firstChange, secondChange, usualGap, swing }) =>
    (firstChange - secondChange - usualGap) / swing);
  assert.deepEqual(unusual, [...unusual].sort((a, b) => b - a));
  assert.equal(new Set(pairs.flatMap(({ first, second }) => [first, second])).size, 20);
});

test("only compares listed stocks", () => {
  assert.deepEqual(found(findDrifted(days(), null, new Set(["AAA", "Q0"]), LATER)).pairs, []);
});

test("says how much history it needs until there are forty moves", () => {
  assert.match(reason(findDrifted(days(PAIR, 40), null, listed(), LATER)), /needs 40 daily moves, and 39 are stored/);
  assert.match(reason(findDrifted(days(PAIR, 2), null, listed(), LATER)), /1 is stored/);
  assert.match(reason(findDrifted([], null, listed(), LATER)), /0 are stored/);
  assert.ok("pairs" in findDrifted(days(PAIR, 41), null, listed(), LATER));
});

test("lists nothing when a recent session is missing, and copes with an older one missing", () => {
  const all = days();
  assert.match(reason(findDrifted(all.filter((_, at) => at !== 55), null, listed(), LATER)), /aren’t all stored/);
  assert.equal(found(findDrifted(all.filter((_, at) => at !== 20), null, listed(), LATER)).pairs.length, 1);
  // The day before the window is needed for the starting price.
  assert.match(reason(findDrifted(all.filter((_, at) => at !== 50), null, listed(), LATER)), /aren’t all stored/);
});

test("leaves today out until it has closed and been collected to the close", () => {
  const all = days();
  const close = Date.parse(all[60].cutoff);
  assert.equal(found(findDrifted(all, null, listed(), close - 1)).to, all[59].session_date);
  assert.equal(found(findDrifted(all, null, listed(), close)).to, "2026-12-11");
  all[60] = { ...all[60], cutoff: new Date(close - 60 * 60_000).toISOString() };
  assert.match(reason(findDrifted(all, null, listed(), LATER)), /latest closed session/);
});

test("lists nothing when the latest closed session is missing, rather than calling older days recent", () => {
  const all = days();
  assert.match(reason(findDrifted(all.slice(0, -1), null, listed(), LATER)), /latest closed session/);
  // Just after the close the day before is still the newest expected.
  assert.equal(found(findDrifted(all.slice(0, -1), null, listed(), Date.parse(all[60].cutoff))).to, all[59].session_date);
  assert.match(reason(findDrifted(all, null, listed(), Date.parse("2029-12-01T00:00:00Z"))), /calendar unavailable/);
});

test("does not call it drift when a pair keeps pulling apart as it always has", () => {
  const steady: Move = () => 0.006;
  assert.deepEqual(drift({ AAA: wave, BBB: add(wave, noise, steady), ...quiet(5) }).pairs, []);
});

test("lists a lead that flipped, and not a usual lead that only narrowed", () => {
  // BBB usually gains on AAA, then falls behind it.
  const flipped: Move = (at) => (at > 50 ? -0.008 : 0.004);
  const [pair] = drift({ AAA: wave, BBB: add(wave, noise, flipped), ...quiet(5) }).pairs;
  assert.deepEqual([pair.first, pair.second], ["AAA", "BBB"]);
  assert.ok(pair.usualGap < -0.03);
  const narrowed: Move = (at) => (at > 50 ? 0.007 : 0.02);
  assert.deepEqual(drift({ AAA: wave, BBB: add(wave, noise, narrowed), ...quiet(5) }).pairs, []);
});

test("leaves out a stock with a recent split or a recent price missing", () => {
  const all = days();
  assert.deepEqual(found(findDrifted(all, split("BBB", all[55].session_date), listed(), LATER)).pairs, []);
  all[55].closes.delete("BBB");
  assert.deepEqual(found(findDrifted(all, null, listed(), LATER)).pairs, []);
});

test("keeps a stock whose split was before the recent days", () => {
  const all = days();
  for (const day of all.slice(20)) day.closes.set("BBB", day.closes.get("BBB")! / 2);
  const [pair] = found(findDrifted(all, split("BBB", all[20].session_date), listed(), LATER)).pairs;
  assert.equal(pair.first, "BBB");
  assert.ok(pair.likeness > 0.9);
});

test("says so when no two stocks have enough shared days to compare", () => {
  const all = days();
  for (const day of all.slice(0, 25)) day.closes.delete("BBB");
  assert.match(reason(findDrifted(all, null, new Set(["AAA", "BBB"]), LATER)), /No two stocks have both/);
  assert.match(reason(findDrifted(days(), null, new Set(["AAA"]), LATER)), /No two stocks have both/);
});
