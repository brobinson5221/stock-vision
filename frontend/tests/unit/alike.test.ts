import assert from "node:assert/strict";
import { test } from "node:test";
import { dailyMoves, findAlike, MIN_MOVES } from "../../src/features/private/alike.ts";
import { previousSession, sessionOn } from "../../src/features/private/market.ts";

// Made-up prices on real session dates.
function sessions(count: number, end = "2026-12-11") {
  const dates = [end];
  while (dates.length < count) dates.unshift(previousSession(dates[0])!.date);
  return dates;
}
const closeOf = (date: string) => new Date((sessionOn(date) as { close: number }).close).toISOString();

const wave = (at: number) => Math.sin(at * 2.1) * 0.02;
const other = (at: number) => Math.cos(at * 0.9) * 0.02;
type Move = (at: number) => number;
// Three quiet stocks hold the middle still, so each stock's figure is its own move.
const STOCKS: Record<string, Move> = {
  AAA: wave,
  TWIN: wave,
  NEAR: (at) => wave(at) + other(at) / 3,
  ODD: other,
  ANTI: (at) => -wave(at),
  Q1: () => 0, Q2: () => 0, Q3: () => 0, Q4: () => 0, Q5: () => 0,
};

function days(count: number, stocks: Record<string, Move> = STOCKS, end?: string) {
  const prices = new Map(Object.keys(stocks).map((symbol) => [symbol, 100]));
  return sessions(count, end).map((session_date, at) => {
    if (at > 0) for (const [symbol, move] of Object.entries(stocks)) prices.set(symbol, prices.get(symbol)! * (1 + move(at)));
    return { session_date, cutoff: closeOf(session_date), closes: new Map(prices) };
  });
}
const listed = new Set(Object.keys(STOCKS));
const LATER = Date.parse("2026-12-12T00:00:00Z");
const split = (symbol: string, ex_date: string) =>
  ({ fetched_at: "2026-12-11T22:00:00Z", rows: [{ symbol, ex_date, old_rate: 1, new_rate: 2 }] });
function found(result: ReturnType<typeof findAlike>) {
  assert.ok("matches" in result, "reason" in result ? result.reason : "");
  return result;
}

test("lists the most alike first and leaves out opposites and the stock itself", () => {
  const all = days(MIN_MOVES + 1);
  const result = found(findAlike(all, "AAA", null, listed, LATER));
  assert.equal(result.matches[0].symbol, "TWIN");
  assert.equal(result.matches[0].likeness.toFixed(2), "1.00");
  assert.equal(result.matches[0].sameWay, MIN_MOVES);
  assert.equal(result.matches[1].symbol, "NEAR");
  assert.ok(result.matches.every(({ symbol, likeness }) => !["AAA", "ANTI", "Q1"].includes(symbol) && likeness > 0 && likeness <= 1));
  assert.deepEqual([result.days, result.from, result.to], [MIN_MOVES, all[1].session_date, "2026-12-11"]);
});

test("lists at most five, with ties in symbol order", () => {
  const twins = Object.fromEntries(["G", "F", "E", "D", "C", "B"].map((symbol) => [symbol, wave]));
  const stocks = { ...STOCKS, ...twins };
  const result = found(findAlike(days(40, stocks), "AAA", null, new Set(Object.keys(stocks)), LATER));
  assert.equal(result.matches.length, 5);
  assert.deepEqual(result.matches.map((match) => match.symbol), ["B", "C", "D", "E", "F"]);
});

test("takes out the day's middle move, so a market-wide swing makes nothing alike", () => {
  const swing = (at: number) => (at % 2 ? 0.05 : -0.05);
  const stocks = Object.fromEntries(Object.entries(STOCKS).map(([symbol, move]) =>
    [symbol, (at: number) => (1 + swing(at)) * (1 + move(at)) - 1]));
  const result = found(findAlike(days(40, stocks), "AAA", null, listed, LATER));
  assert.equal(result.matches[0].symbol, "TWIN");
  assert.ok(!result.matches.some(({ symbol }) => symbol.startsWith("Q")));
});

test("says how many moves it has until there are thirty", () => {
  const short = findAlike(days(MIN_MOVES), "AAA", null, listed, LATER);
  assert.ok("reason" in short);
  assert.match(short.reason, /needs 30 daily moves, and 29 are stored for AAA/);
  const two = findAlike(days(2), "AAA", null, listed, LATER);
  assert.ok("reason" in two && two.reason.includes("1 is stored"));
  for (const empty of [findAlike([], "AAA", null, listed, LATER), findAlike(days(40), "NONE", null, listed, LATER)]) {
    assert.ok("reason" in empty && empty.reason.includes("0 are stored"));
  }
});

test("drops only the split stock's move across the split", () => {
  const all = days(40);
  const ex = all[20].session_date;
  for (const day of all.slice(20)) day.closes.set("TWIN", day.closes.get("TWIN")! / 2);
  const result = found(findAlike(all, "AAA", split("TWIN", ex), listed, LATER));
  assert.deepEqual([result.matches[0].symbol, result.matches[0].days], ["TWIN", 38]);
  assert.equal(result.matches[0].likeness.toFixed(2), "1.00");
  const moves = dailyMoves(all, split("TWIN", ex), LATER);
  assert.deepEqual(moves.filter((day) => !day.bySymbol.has("TWIN")).map((day) => day.session_date), [ex]);
  assert.ok(moves.every((day) => day.bySymbol.has("AAA")));
});

test("finds a split dated on a day with no session, and ignores ones outside the pair", () => {
  const all = days(40); // Dec 4 is a Friday and Dec 7 a Monday.
  const missing = (ex: string) => dailyMoves(all, split("AAA", ex), LATER).filter((day) => !day.bySymbol.has("AAA"))
    .map((day) => day.session_date);
  assert.deepEqual(missing("2026-12-05"), ["2026-12-07"]);
  assert.deepEqual(missing("2026-12-07"), ["2026-12-07"]);
  assert.deepEqual(missing("2026-12-04"), ["2026-12-04"]);
  assert.deepEqual(missing("2026-12-14"), []);
  assert.deepEqual(missing(all[0].session_date), []);
});

test("never bridges a missing session", () => {
  const all = days(40);
  const gap = all.filter((_, at) => at !== 10);
  assert.equal(dailyMoves(gap, null, LATER).length, 37);
});

test("leaves out both moves around a session that stopped early or has not finished", () => {
  const all = days(40);
  all[10] = { ...all[10], cutoff: new Date(Date.parse(all[10].cutoff) - 60 * 60_000).toISOString() };
  all[39] = { ...all[39], cutoff: new Date(Date.parse(all[39].cutoff) - 10 * 60_000).toISOString() };
  assert.equal(dailyMoves(all, null, LATER).length, 36);
});

test("counts a full early-close session, and a last price five minutes before the close", () => {
  const all = days(5, STOCKS, "2026-12-01"); // Includes Nov 27, which closed at 1 PM.
  assert.ok(all.some((day) => day.session_date === "2026-11-27"));
  all[4] = { ...all[4], cutoff: new Date(Date.parse(all[4].cutoff) - 5 * 60_000).toISOString() };
  assert.equal(dailyMoves(all, null, LATER).length, 4);
});

test("uses the days both stocks have, and needs thirty of them", () => {
  const all = days(40);
  all[5].closes.delete("TWIN");
  assert.equal(found(findAlike(all, "AAA", null, listed, LATER)).matches[0].days, 37);
  for (const day of all.slice(0, 15)) day.closes.delete("TWIN");
  assert.ok(!found(findAlike(all, "AAA", null, listed, LATER)).matches.some(({ symbol }) => symbol === "TWIN"));
  const alone = findAlike(days(40), "AAA", null, new Set(["AAA", "NEW"]), LATER);
  assert.ok("reason" in alone && alone.reason.endsWith("the most any other stock has is 0."));
  const close = days(40);
  for (const day of close.slice(0, 11)) day.closes.delete("TWIN");
  const near = findAlike(close, "AAA", null, new Set(["AAA", "TWIN"]), LATER);
  assert.ok("reason" in near && near.reason.endsWith("is 28."));
});

test("leaves out stocks that are no longer listed, and returns an empty list when nothing matches", () => {
  const all = days(40);
  assert.deepEqual(found(findAlike(all, "AAA", null, new Set(["AAA", "NEAR"]), LATER)).matches.map((match) => match.symbol), ["NEAR"]);
  assert.deepEqual(found(findAlike(all, "AAA", null, new Set(["AAA", "ANTI", "Q1"]), LATER)).matches, []);
});

test("has nothing to compare for a stock that never leaves the middle", () => {
  const result = findAlike(days(40), "Q1", null, listed, LATER);
  assert.ok("reason" in result && result.reason.includes("never changed"));
});

test("ignores moves older than the split list reaches", () => {
  const moves = dailyMoves(days(90), null, LATER);
  assert.ok(moves[0].session_date >= "2026-09-14");
  assert.equal(moves.length, 64); // 13 weeks less Thanksgiving, out of 89 stored.
});

test("leaves today out until the session has closed", () => {
  const all = days(40);
  const close = Date.parse(all[39].cutoff);
  all[39] = { ...all[39], cutoff: new Date(close - 5 * 60_000).toISOString() };
  assert.equal(dailyMoves(all, null, close - 1).length, 38);
  assert.equal(dailyMoves(all, null, close).length, 39);
});

test("goes back no further than a newer split list reaches", () => {
  const all = days(90);
  const refreshed = { fetched_at: "2026-12-16T12:00:00Z", rows: [] };
  assert.ok(dailyMoves(all, refreshed, LATER)[0].session_date >= "2026-09-19");
  assert.ok(dailyMoves(all, null, LATER)[0].session_date < "2026-09-19");
});
