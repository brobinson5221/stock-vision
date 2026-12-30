import assert from "node:assert/strict";
import test from "node:test";
import { findPeriodMovers } from "../../src/features/private/months.ts";

const NOW = Date.parse("2026-12-31T16:00:00Z");
const SESSION = "2026-12-31"; // 30 days before is 2026-12-01; 90 days before is 2026-10-02.
const row = (symbol: string, price: number | null) => ({ symbol, price }) as never;
const day = (session_date: string, closes: Record<string, number> = { AAA: 100 }) =>
  ({ session_date, cutoff: `${session_date}T21:00:00Z`, closes: new Map(Object.entries(closes)) });
const split = (symbol: string, ex_date: string, old_rate: number, new_rate: number) =>
  ({ symbol, ex_date, old_rate, new_rate });
const splits = (rows: ReturnType<typeof split>[] = [], fetched_at = "2026-12-31T09:00:00Z") => ({ fetched_at, rows });
const find = (days: ReturnType<typeof day>[], rows = [row("AAA", 110)], stored = splits(), span = 30) =>
  findPeriodMovers(rows, days, stored, SESSION, span, NOW);
const ranked = (found: ReturnType<typeof findPeriodMovers>) => {
  assert.ok(!("reason" in found), JSON.stringify(found));
  return found;
};
const reason = (found: ReturnType<typeof findPeriodMovers>) => {
  assert.ok("reason" in found, JSON.stringify(found));
  return found.reason;
};

test("starts on the first stored day in the window, not before it", () => {
  const found = ranked(find([day("2026-11-30", { AAA: 1 }), day("2026-12-01"), day("2026-12-02", { AAA: 2 })]));
  assert.equal(found.since, "2026-12-01");
  assert.equal(found.up[0].move, 0.1);
  // Five days late still counts (holidays); six is missing history.
  assert.equal(ranked(find([day("2026-12-06")])).since, "2026-12-06");
  assert.match(reason(find([day("2026-12-07")])), /stored days start .*Dec 7.*fills in around .*Jan 6/);
});

test("uses 90 calendar days for three months", () => {
  const days = [day("2026-10-02"), day("2026-12-01", { AAA: 200 })];
  assert.equal(ranked(find(days, undefined, splits(), 90)).since, "2026-10-02");
  assert.match(reason(find([day("2026-12-01")], undefined, splits(), 90)), /Not enough stored days yet/);
});

test("says history is missing rather than guessing", () => {
  assert.match(reason(find([])), /no earlier day is stored/);
  // The shown session is not its own starting point.
  assert.match(reason(find([day(SESSION)])), /no earlier day is stored/);
  // Older days exist, but the collector missed the stretch around the date wanted.
  assert.match(reason(find([day("2026-10-05"), day("2026-12-20")])), /No stored day is near/);
  assert.match(reason(find([day("2026-10-05")])), /No stored day is near/);
});

test("restates the starting price for forward, reverse and repeated splits", () => {
  const start = day("2026-12-01", { FOUR: 400, TEN: 2, TWICE: 120 });
  const found = ranked(find([start], [row("FOUR", 110), row("TEN", 18), row("TWICE", 25)], splits([
    split("FOUR", "2026-12-10", 1, 4), split("TEN", "2026-12-10", 10, 1),
    split("TWICE", "2026-12-08", 1, 2), split("TWICE", "2026-12-15", 1, 3),
  ])));
  assert.deepEqual(found.up.map((mover) => [mover.symbol, mover.from, mover.move]),
    [["TWICE", 20, 0.25], ["FOUR", 100, 0.1]]);
  assert.deepEqual(found.down.map((mover) => [mover.symbol, mover.from, mover.move]), [["TEN", 20, -0.1]]);
});

test("applies only splits after the start day and up to the shown day", () => {
  const from = (ex_date: string) => ranked(find([day("2026-12-01")], [row("AAA", 110)],
    splits([split("AAA", ex_date, 1, 2)]))).up[0]?.from;
  assert.equal(from("2026-11-20"), 100);
  assert.equal(from("2026-12-01"), 100);
  assert.equal(from("2026-12-02"), 50);
  assert.equal(from(SESSION), 50);
  assert.equal(from("2027-01-05"), 100); // announced, not yet in effect
});

test("ranks nothing without current split data", () => {
  const days = [day("2026-12-01")];
  const of = (stored: Parameters<typeof findPeriodMovers>[2]) =>
    reason(findPeriodMovers([row("AAA", 110)], days, stored, SESSION, 30, NOW));
  assert.match(of(undefined), /No stock split list is loaded/);
  assert.match(of(null), /unavailable/);
  assert.match(of(splits([], "2026-12-26T09:00:00Z")), /out of date/);
  assert.match(reason(findPeriodMovers([], days, splits(), undefined, 30, NOW)), /No private snapshot/);
});

test("leaves out what it cannot compare, breaks ties by symbol and shows twenty", () => {
  const symbols = Array.from({ length: 25 }, (_, at) => `S${String(at).padStart(2, "0")}`);
  const start = day("2026-12-01", { ...Object.fromEntries(symbols.map((symbol) => [symbol, 100])), FLAT: 100, GONE: 100 });
  const found = ranked(find([start], [
    ...[...symbols].reverse().map((symbol) => row(symbol, 90)),
    row("FLAT", 100), row("GONE", null), row("NEW", 50),
  ]));
  assert.deepEqual(found.down.map((mover) => mover.symbol), symbols.slice(0, 20));
  assert.deepEqual(found.up, []);
  assert.equal(found.leftOut, 2);
  assert.match(reason(find([start], [row("NEW", 50)])), /No stock/);
});

test("starts no earlier than the split list reaches", () => {
  // Fetched Dec 31, so the list is complete for days from Oct 1; a Dec 28 fetch reaches Sep 28.
  const days = [day("2026-10-02"), day("2026-10-05")];
  const at = (session: string, fetched: string) => findPeriodMovers(
    [row("AAA", 110)], days, splits([], `${fetched}T09:00:00Z`), session, 90, Date.parse(`${fetched}T16:00:00Z`));
  assert.equal(ranked(at("2026-12-31", "2026-12-31")).since, "2026-10-02");
  // A shown session older than the split fetch moves the start later, then refuses.
  assert.equal(ranked(at("2026-12-31", "2027-01-02")).since, "2026-10-05");
  assert.match(reason(at("2026-12-31", "2027-01-08")), /does not reach back far enough/);
});
