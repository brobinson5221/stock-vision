// Runs in a non-Eastern zone so any accidental use of the machine's zone shows up.
process.env.TZ = "Asia/Tokyo";

import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPrivateData, indexRows, InvalidPrivateData, UNCLASSIFIED, withDoubts } from "../../src/features/private/data.ts";
import { rangePosition } from "../../src/features/private/range.ts";
import { describeFreshness, easternInstant, sessionOn, type CollectorDay } from "../../src/features/private/market.ts";

const at = (date: string, hour: number, minute: number) => easternInstant(date, hour, minute);
const iso = (instant: number) => new Date(instant).toISOString();
function snapshot(date: string, hour: number, minute: number) {
  return { session_date: date, cutoff: iso(at(date, hour, minute)), published_at: iso(at(date, hour, minute) + 30_000) };
}

test("Eastern session times follow daylight saving", () => {
  assert.equal(iso(at("2026-03-06", 9, 30)), "2026-03-06T14:30:00.000Z");
  assert.equal(iso(at("2026-03-09", 9, 30)), "2026-03-09T13:30:00.000Z");
  assert.equal(iso(at("2026-10-30", 16, 0)), "2026-10-30T20:00:00.000Z");
  assert.equal(iso(at("2026-11-02", 16, 0)), "2026-11-02T21:00:00.000Z");
});

test("weekends, holidays, early closes and missing years", () => {
  assert.equal(sessionOn("2026-12-12"), null);
  assert.equal(sessionOn("2026-12-25"), null);
  const early = sessionOn("2026-12-24");
  assert.ok(early && early !== "unavailable");
  assert.equal(iso(early.close), "2026-12-24T18:00:00.000Z");
  assert.equal(sessionOn("2031-01-02"), "unavailable");
});

const days: CollectorDay[] = [{ session_date: "2026-12-11", status: "start_window_missed" }];
const cases: [string, number, ReturnType<typeof snapshot> | null, { stale: boolean; previous?: boolean; text: string }][] = [
  ["at the open, yesterday's prices are marked", at("2026-12-11", 9, 30), snapshot("2026-12-10", 15, 55),
    { stale: false, previous: true, text: "Previous session prices from Thu, Dec 10, 2026. Today's first snapshot" }],
  ["a slow first sweep is still inside the grace", at("2026-12-11", 9, 41), snapshot("2026-12-10", 15, 55),
    { stale: false, previous: true, text: "Today's first snapshot is due shortly." }],
  ["a missed start is explained after the grace", at("2026-12-11", 9, 42), snapshot("2026-12-10", 15, 55),
    { stale: true, previous: true, text: "Nothing has been published today. Collection didn't start (the worker started too late)." }],
  ["live data", at("2026-12-11", 11, 3), snapshot("2026-12-11", 10, 55),
    { stale: false, text: "Live session" }],
  ["a normal slow sweep plus a reload is not stale", at("2026-12-11", 11, 7), snapshot("2026-12-11", 10, 55),
    { stale: false, text: "Live session" }],
  ["stale mid-session", at("2026-12-11", 11, 8), snapshot("2026-12-11", 10, 55),
    { stale: true, text: "Latest snapshot is 13 minutes old." }],
  ["the last publish may land after the close", at("2026-12-11", 16, 1), snapshot("2026-12-11", 15, 50),
    { stale: false, text: "Live session" }],
  ["complete session after the close", at("2026-12-11", 18, 0), snapshot("2026-12-11", 15, 55),
    { stale: false, text: "Last intraday snapshot, Fri, Dec 11, 2026 3:55 PM ET (market closed)." }],
  ["collection stopped early", at("2026-12-11", 18, 0), snapshot("2026-12-11", 14, 15),
    { stale: true, text: "Collection stopped early at 2:15 PM ET on Fri, Dec 11, 2026." }],
  ["weekend keeps Friday's final snapshot", at("2026-12-13", 12, 0), snapshot("2026-12-11", 15, 55),
    { stale: false, text: "Last intraday snapshot, Fri, Dec 11, 2026" }],
  ["a missed day shows the expected date", at("2026-12-11", 20, 0), snapshot("2026-12-10", 15, 55),
    { stale: true, text: "Latest data is from Thu, Dec 10, 2026, not Fri, Dec 11, 2026. Collection didn't start" }],
  ["before the open, the previous session is expected", at("2026-12-14", 8, 0), snapshot("2026-12-11", 15, 55),
    { stale: false, text: "Last intraday snapshot, Fri, Dec 11, 2026" }],
  ["holiday keeps the day before", at("2026-12-25", 12, 0), snapshot("2026-12-24", 12, 55),
    { stale: false, text: "Last intraday snapshot, Thu, Dec 24, 2026 12:55 PM ET" }],
  ["early close stopped before the 12:55 slot", at("2026-12-24", 15, 0), snapshot("2026-12-24", 12, 30),
    { stale: true, text: "Collection stopped early at 12:30 PM ET" }],
  ["calendar year missing", Date.parse("2031-01-02T15:00:00Z"), snapshot("2026-12-11", 15, 55),
    { stale: true, text: "Market calendar unavailable" }],
  ["nothing published yet", at("2026-12-11", 12, 0), null,
    { stale: true, text: "No private snapshot has been published yet." }],
];
for (const [name, now, latest, expected] of cases) {
  test(`freshness: ${name}`, () => {
    const result = describeFreshness(now, latest, days);
    assert.equal(result.stale, expected.stale);
    assert.equal(result.previousSession, expected.previous ?? false);
    assert.ok(result.message.includes(expected.text), result.message);
    // Only old prices get the warning; a missing calendar or snapshot says its own reason.
    const old = expected.stale && latest !== null && !expected.text.startsWith("Market calendar");
    assert.equal(result.message.startsWith("Data is stale. "), old, result.message);
  });
}

const view = {
  session_date: "2026-12-11",
  session_open: "2026-12-11T14:30:00Z",
  session_close: "2026-12-11T21:00:00Z",
  cutoff: "2026-12-11T16:00:00Z",
  published_at: "2026-12-11T16:00:40Z",
  symbol_count: 3, fresh: 1, missing: 1,
  rows: [
    { symbol: "AAA", close: 10.5, bar_end: "2026-12-11T16:00:00Z" },
    { symbol: "BBB", close: 20, bar_end: "2026-12-11T15:54:00Z" },
    { symbol: "CCC", close: null, bar_end: null },
  ],
};

test("rows keep their own bar time and missing prices stay missing", () => {
  const data = buildPrivateData(view, [{ symbol: "AAA", name: "Alpha Inc", sector: "Energy" }], []);
  assert.deepEqual(data.rows.map((row) => [row.symbol, row.name, row.sector, row.price, row.older_bar]), [
    ["AAA", "Alpha Inc", "Energy", 10.5, false],
    ["BBB", "BBB", UNCLASSIFIED, 20, true],
    ["CCC", "CCC", UNCLASSIFIED, null, false],
  ]);
  assert.equal(buildPrivateData(null, [], []).rows.length, 0);
});

for (const [name, change] of [
  ["a zero price", { rows: [{ symbol: "AAA", close: 0, bar_end: "2026-12-11T16:00:00Z" }, ...view.rows.slice(1)] }],
  ["a bar after the cutoff", { rows: [{ symbol: "AAA", close: 1, bar_end: "2026-12-11T16:01:00Z" }, ...view.rows.slice(1)] }],
  ["a price without a bar time", { rows: [{ symbol: "AAA", close: 1, bar_end: null }, ...view.rows.slice(1)] }],
  ["a row count that disagrees", { symbol_count: 4 }],
  ["a duplicate symbol", { rows: [view.rows[0], view.rows[0], view.rows[2]] }],
  ["a cutoff after the close", { cutoff: "2026-12-11T21:05:00Z" }],
] as const) {
  test(`rejects ${name}`, () => {
    assert.throws(() => buildPrivateData({ ...view, ...change }, [], []), InvalidPrivateData);
  });
}

test("marks only stocks doubted inside the shown session, and survives bad answers", () => {
  const data = buildPrivateData(view, [], []);
  const marked = (values: unknown) => withDoubts(data, values).rows.filter((row) => row.doubted).map((row) => row.symbol);
  const at = (symbol: string, time: unknown) => ({ symbol, bar_start: time });
  const before = new Date(Date.parse(view.session_open) - 60_000).toISOString();
  assert.deepEqual(marked([at("AAA", view.session_open), at("BBB", before), at("CCC", view.cutoff)]), ["AAA"]);
  assert.deepEqual(marked([at("NOPE", view.session_open), at("AAA", "soon"), at("BBB", 5), null, "x"]), []);
  for (const answer of [undefined, null, {}, "error"]) assert.deepEqual(marked(answer), []);
  assert.deepEqual(withDoubts(buildPrivateData(null, [], []), [at("AAA", view.session_open)]).rows, []);
});

test("rejects an unknown collector status", () => {
  assert.throws(() => buildPrivateData(null, [], [{ session_date: "2026-12-11", status: "ok" }]), InvalidPrivateData);
});

test("places a price in its 52-week range, clamped, and only with both ends", () => {
  assert.equal(rangePosition(175, 100, 200), 0.75);
  assert.deepEqual([rangePosition(90, 100, 200), rangePosition(210, 100, 200)], [0, 1]);
  for (const [price, low, high] of [[null, 100, 200], [150, null, 200], [150, 100, null], [150, 100, 100]]) {
    assert.equal(rangePosition(price, low, high), null);
  }
});

test("fundamentals fill their columns, and a bad or missing view keeps the prices", () => {
  const row = { symbol: "AAA", market_cap: 5_000_000, pe_ratio: -3, eps: -1.25, fetched_at: "2026-12-11T22:00:00Z" };
  const data = buildPrivateData(view, [], [], [row]);
  assert.deepEqual([data.rows[0].market_cap, data.rows[0].pe_ratio], [5_000_000, -3]);
  assert.deepEqual([data.rows[1].market_cap, data.rows[1].pe_ratio], [null, null]);
  assert.deepEqual([data.rows[0].eps, data.rows[1].eps], [-1.25, null]);
  assert.equal(data.fundamentals?.fetched_at, row.fetched_at);
  // The 52-week ends are read when present, and an absent one is null.
  assert.equal(data.fundamentals?.rows.get("AAA")?.week52_high, null);
  const ranged = buildPrivateData(view, [], [], [{ ...row, week52_low: 8, week52_high: 12 }]);
  assert.deepEqual([ranged.fundamentals?.rows.get("AAA")?.week52_low, ranged.fundamentals?.rows.get("AAA")?.week52_high], [8, 12]);
  for (const bad of [null, [{ ...row, week52_low: "8" }], [{ ...row, pe_ratio: "3" }], [{ ...row, eps: "3" }], [{ ...row, fetched_at: "no" }]]) {
    const result = buildPrivateData(view, [], [], bad);
    assert.equal(result.fundamentals, null);
    assert.equal(result.rows[0].price, 10.5);
    assert.equal(result.rows[0].pe_ratio, null);
  }
});

test("the distance from the 52-week high is a percent below it, and never above it", () => {
  const off = (week52_high: number | null) => buildPrivateData(view, [], [],
    [{ symbol: "AAA", market_cap: null, pe_ratio: null, week52_high, fetched_at: "2026-12-11T22:00:00Z" }]).rows[0].from_high_pct;
  assert.equal(off(21), -50); // The price is 10.5.
  assert.equal(off(10.5), 0);
  assert.equal(off(10), 0); // A new high since the daily fetch.
  assert.equal(off(null), null);
  assert.equal(off(0), null);
});

test("the index rows are the ones with a sector, or all of them when none has one", () => {
  const listed = { symbol: "AAA", sector: "Energy" } as Parameters<typeof indexRows>[0][number];
  const extra = { symbol: "XTRA", sector: UNCLASSIFIED } as typeof listed;
  assert.deepEqual(indexRows([listed, extra]), [listed]);
  assert.deepEqual(indexRows([extra]), [extra]);
  assert.deepEqual(indexRows([]), []);
});
