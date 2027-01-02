import assert from "node:assert/strict";
import { test } from "node:test";
import { readFilings, readNews, readRatings } from "../../src/features/private/stockRecords.ts";
import { whatsNew, type SourceId } from "../../src/features/private/whatsNew.ts";

// Eastern time here is still December 11.
const NOW = Date.parse("2026-12-12T02:00:00Z");
const fetched_at = "2026-12-11T21:30:00Z";
const empty: Record<SourceId, unknown[]> = { news: [], filings: [], insiders: [], ratings: [] };
const story = (headline: string, published_at: string) =>
  ({ headline, source: "Wire", url: `https://example.test/${headline}`, published_at });
const news = (symbol: string, ...items: object[]) => ({ symbol, fetched_at, items });
const filing = (filed: string, url = "https://www.sec.gov/x") => ({ form: "8-K", filed, url });
const trade = (filed: string) => ({ name: "Pat Example", kind: "buy", date: "2026-12-01", filed, shares: 1, price: 5 });
const totals = { buys: 1, bought: 5, sales: 0, sold: 0 };
const month = (period: string, buy: number) => ({ period, buy, hold: 2, sell: 1 });
const ratings = (...months: object[]) => [{ symbol: "AAA", fetched_at, months }];
const texts = (answers: Partial<Record<SourceId, unknown[] | null>>, symbols = ["AAA"]) =>
  whatsNew(symbols, { ...empty, ...answers }, NOW).stocks.flatMap(({ items }) => items.map(({ text }) => text));

test("keeps the last seven Eastern days of headlines, filings and insider reports", () => {
  assert.deepEqual(texts({ news: [news("AAA",
    story("edge", "2026-12-05T05:00:00Z"), // Midnight Eastern, December 5.
    story("too-old", "2026-12-05T04:59:00Z"),
  )] }), ["edge (Wire)"]);
  assert.deepEqual(texts({ filings: [news("AAA", filing("2026-12-05"), filing("2026-12-04"))] }),
    ["Current report (8-K) filed with the SEC"]);
  assert.deepEqual(texts({ insiders: [{ symbol: "AAA", fetched_at, totals, items: [trade("2026-12-05"), trade("2026-12-04")] }] }),
    ["Insider Pat Example bought 1 share on Tue, Dec 1, 2026"]);
});

test("shows a rating change only when the counts differ in a recent month", () => {
  assert.deepEqual(texts({ ratings: ratings(month("2026-11-01", 5), month("2026-12-01", 7)) }),
    ["Analyst ratings changed: 7 buy, 2 hold, 1 sell (the month before: 5, 2, 1)."]);
  assert.deepEqual(texts({ ratings: ratings(month("2026-11-01", 5), month("2026-12-01", 5)) }), []);
  assert.deepEqual(texts({ ratings: ratings(month("2026-12-01", 5)) }), []);
  assert.deepEqual(texts({ ratings: ratings(month("2026-09-01", 5), month("2026-10-01", 7)) }), []);
});

test("a source that failed, such as filings switched off, hides nothing else", () => {
  const { stocks, sources } = whatsNew(["AAA"], {
    ...empty, filings: null, news: [news("AAA", story("kept", "2026-12-11T15:00:00Z"))],
  }, NOW);
  assert.deepEqual(stocks.map(({ symbol }) => symbol), ["AAA"]);
  assert.deepEqual(sources.map(({ label, unavailable }) => [label, unavailable]), [
    ["Headlines", false], ["SEC filings", true], ["Insider trades", false], ["Analyst ratings", false],
  ]);
  assert.deepEqual(sources[1].missing, []);
});

test("names stocks with nothing stored or an unreadable row, and never calls them quiet silently", () => {
  const { sources } = whatsNew(["AAA", "BBB", "CCC"], {
    ...empty, news: [news("AAA"), { symbol: "BBB", fetched_at: "no", items: [] }, null],
  }, NOW);
  assert.deepEqual(sources[0].missing, ["BBB", "CCC"]);
  assert.deepEqual(sources[1].missing, ["AAA", "BBB", "CCC"]);
});

test("says when a stored row is old, by each source's own measure", () => {
  const at = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
  const { sources } = whatsNew(["AAA", "BBB"], {
    news: [{ symbol: "AAA", fetched_at: at(5), items: [] }, { symbol: "BBB", fetched_at: at(3), items: [] }],
    filings: [{ symbol: "AAA", fetched_at: at(5), items: [] }],
    insiders: [{ symbol: "AAA", fetched_at: at(14), totals, items: [] }, { symbol: "BBB", fetched_at: at(16), totals, items: [] }],
    ratings: [{ symbol: "AAA", fetched_at: at(22), months: [] }, { symbol: "BBB", fetched_at: at(20), months: [] }],
  }, NOW);
  assert.deepEqual(sources.map(({ old }) => old), [["AAA"], ["AAA"], ["BBB"], ["AAA"]]);
});

test("shows only watched stocks, newest first, and drops unsafe links", () => {
  const { stocks } = whatsNew(["AAA", "BBB"], { ...empty, news: [
    news("AAA", story("older", "2026-12-08T15:00:00Z")),
    news("BBB", story("newer", "2026-12-10T15:00:00Z"), { ...story("bad", "2026-12-10T15:00:00Z"), url: "javascript:alert(1)" }),
    news("ZZZ", story("unwatched", "2026-12-10T15:00:00Z")),
  ] }, NOW);
  assert.deepEqual(stocks.map(({ symbol, items }) => [symbol, items.length]), [["BBB", 1], ["AAA", 1]]);
  assert.deepEqual(texts({ filings: [news("AAA", filing("2026-12-11", "https://example.test/x"))] }), []);
});

test("the stock page's readers still refuse damaged rows", () => {
  for (const read of [readNews, readFilings, readRatings]) {
    assert.equal(read({ items: {}, months: {}, fetched_at }), null);
    assert.equal(read({ items: [], months: [], fetched_at: "no" }), null);
    assert.equal(read(null)?.fetched, undefined);
  }
});
