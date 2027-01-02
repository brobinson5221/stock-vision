// Exact edges that breaking the code on purpose showed no other test was watching.
import assert from "node:assert/strict";
import { test } from "node:test";
import { backtest, readDailyCloses } from "../../src/features/private/backtest.ts";
import { chart, readCandles } from "../../src/features/private/candleMath.ts";
import { buildPrivateData, InvalidPrivateData, readFundamentals } from "../../src/features/private/data.ts";
import { describeStorage } from "../../src/features/private/storage.ts";
import type { ScreenerRow } from "../../src/features/screener/browse.ts";

const MB = 1024 * 1024;
const at = (time: string) => `2026-12-11T${time}:00Z`;

const good = {
  session_date: "2026-12-11", session_open: at("14:30"), session_close: at("21:00"), cutoff: at("15:00"),
  published_at: at("15:01"), symbol_count: 1, fresh: 1, missing: 0,
  rows: [{ symbol: "AAA", close: 10, bar_end: at("15:00") }],
};
const build = (change: object) => buildPrivateData({ ...good, ...change }, [], []);
const rowed = (row: object) => build({ rows: [{ ...good.rows[0], ...row }] });

test("a snapshot is accepted on its edges and refused just past them", () => {
  assert.equal(build({ cutoff: at("21:00"), rows: [{ symbol: "AAA", close: null, bar_end: null }] }).rows.length, 1);
  assert.equal(build({ symbol_count: 0, fresh: 0, rows: [] }).rows.length, 0);
  for (const bad of [{ cutoff: at("14:30") }, { cutoff: at("21:01") }, { fresh: -1 }, { missing: 0.5 }, { missing: "0" }]) {
    assert.throws(() => build(bad), InvalidPrivateData, JSON.stringify(bad));
  }
  for (const bad of [{ close: 0 }, { close: -1 }, { close: "10" }, { bar_end: at("14:30") }, { bar_end: at("15:01") }]) {
    assert.throws(() => rowed(bad), InvalidPrivateData, JSON.stringify(bad));
  }
});

test("a price is older only when more than five minutes behind, and an unknown stock keeps its symbol", () => {
  assert.equal(rowed({ bar_end: at("14:55") }).rows[0].older_bar, false);
  assert.equal(rowed({ bar_end: at("14:54") }).rows[0].older_bar, true);
  assert.equal(rowed({}).rows[0].name, "AAA");
});

test("company figures keep their values, date from the oldest, and refuse non-numbers", () => {
  const figure = {
    symbol: "AAA", market_cap: 1, pe_ratio: 2, eps: 3, dividend_yield: 4, week52_high: 20, week52_low: 5,
    revenue_growth: 6, net_margin: 7, debt_to_equity: 8,
    fetched_at: at("10:00"),
  };
  const read = readFundamentals([figure, { ...figure, symbol: "BBB", fetched_at: at("09:00") }])!;
  assert.equal(read.fetched_at, at("09:00"));
  const { symbol, fetched_at, ...values } = figure;
  // Columns an older view does not have read as empty.
  const empty = { price_to_sales: null, price_to_book: null, return_on_equity: null, quick_ratio: null,
    payout_ratio: null, dividend_growth: null };
  assert.deepEqual(read.rows.get(symbol), { ...values, ...empty }, fetched_at);
  const row = buildPrivateData(good, [], [], [figure]).rows[0];
  assert.deepEqual(
    [row.market_cap, row.pe_ratio, row.eps, row.dividend_yield, row.from_high_pct], [1, 2, 3, 4, -50]);
  for (const bad of ["7", Infinity, Number.NaN, true]) {
    assert.equal(readFundamentals([{ ...figure, eps: bad }]), null, String(bad));
  }
});

test("the database note changes exactly at its limits", () => {
  const note = (bytes: number, sessions = 0, snapshot_bytes = 0) =>
    describeStorage({ bytes, sessions, snapshot_bytes });
  assert.equal(note(0), null);
  assert.equal(note(500 * MB - 1)!.warn, false);
  assert.deepEqual(note(500 * MB), { text: "Database: 500 MB of the free 500 MB used. It is over the limit.", warn: true });
  assert.deepEqual(note(MB), { text: "Database: 1 MB of the free 500 MB used.", warn: false });
  assert.match(note(MB, 1, MB)!.text, /level off near 63 MB/);
  assert.equal(note(400 * MB - 1, 63)!.warn, false);
  assert.equal(note(400 * MB, 63)!.warn, true);
  // Levelling off exactly at the limit counts as filling up.
  assert.match(note(438 * MB, 1, MB)!.text, /about 62 more trading sessions/);
});

const closes = (date: string, values: Record<string, unknown>) =>
  ({ session_date: date, cutoff: `${date}T21:00:00Z`, closes: values });

test("stored closes are refused when any one is not above zero", () => {
  for (const bad of [0, -1, "5", null]) {
    assert.equal(readDailyCloses([closes("2026-12-09", { AAA: 10, BBB: bad })]), null, String(bad));
  }
});

test("a back-test picks movers in order and averages only what still has a price", () => {
  const days = readDailyCloses([
    closes("2026-12-08", { AAA: 10, BBB: 10, CCC: 10, DDD: 10 }),
    closes("2026-12-09", { AAA: 11, BBB: 12, CCC: 9, DDD: 10, EEE: 1 }),
    closes("2026-12-10", { AAA: 11, CCC: 18 }),
  ])!;
  const rows = ["AAA", "BBB", "CCC", "DDD", "EEE"].map((symbol) => ({ symbol }) as ScreenerRow);
  const result = backtest("gainers", rows, days, 1);
  assert.ok("picks" in result);
  assert.deepEqual(result.picks.map((pick) => pick.symbol), ["AAA"]);
  assert.deepEqual([result.missing, result.rose, result.average, result.market], [1, 0, 0, 0.5]);
});

const candle = (slot: number, open: number, high: number, low: number, close: number) =>
  ({ session_date: "2026-12-11", slot, starts_at: at("14:30"), open, high, low, close });

test("a candle with a zero price or a part-slot is refused", () => {
  assert.equal(readCandles([candle(0, 10, 11, 0, 10)]), null);
  assert.equal(readCandles([candle(0.5, 10, 11, 9, 10)]), null);
  assert.equal(readCandles([candle(-1, 10, 11, 9, 10)]), null);
});

test("candles are drawn to scale between round price lines", () => {
  const drawn = chart(readCandles([candle(0, 12, 16, 11, 15), candle(1, 15, 19, 14, 14)])!, 130, 116);
  assert.deepEqual(drawn.ticks, [{ value: 10, y: 108 }, { value: 15, y: 58 }, { value: 20, y: 8 }]);
  assert.equal(drawn.slots, 13);
  const [first, second] = drawn.drawn;
  assert.deepEqual(
    [first.x, first.width, first.wickTop, first.wickBottom, first.top, first.body, first.end, first.way],
    [5, 7.2, 48, 98, 58, 30, 58, "rose"]);
  assert.deepEqual([second.x, second.top, second.body, second.way], [15, 58, 10, "fell"]);
  assert.equal(chart(readCandles([candle(14, 1, 1, 1, 1)])!, 150, 116).slots, 15);
});

test("sales growth, profit margin and debt are read, and are empty from an older view", () => {
  const old = { symbol: "AAA", market_cap: 1, pe_ratio: 2, fetched_at: at("10:00") };
  const figures = { revenue_growth: -100, net_margin: 0, debt_to_equity: 0 };
  const read = (row: object) => buildPrivateData(good, [], [], [row]).rows[0];
  const full = read({ ...old, ...figures });
  assert.deepEqual([full.revenue_growth, full.net_margin, full.debt_to_equity], [-100, 0, 0]);
  const before = read(old);
  assert.deepEqual([before.revenue_growth, before.net_margin, before.debt_to_equity], [null, null, null]);
  assert.equal(before.pe_ratio, 2);
  for (const key of Object.keys(figures)) {
    for (const bad of ["7", Infinity, Number.NaN, true, {}]) {
      assert.equal(readFundamentals([{ ...old, [key]: bad }]), null, `${key} ${String(bad)}`);
    }
  }
});
