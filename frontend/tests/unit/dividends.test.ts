import assert from "node:assert/strict";
import test from "node:test";
import { dividendText, readDividends } from "../../src/features/private/dividends.ts";

const row = { symbol: "SYN01", ex_date: "2027-01-04", payable_date: "2027-01-29", rate: 0.2745, special: false };
const list = (...rows: object[]) => readDividends({ fetched_at: "2026-12-30T22:00:00Z", rows })!;
const at = (iso: string) => Date.parse(iso);

test("the buy-by day is the session before the ex-date, across a weekend and holiday", () => {
  // Monday January 4: the session before is Thursday December 31 (January 1 is a holiday).
  assert.equal(
    dividendText(list(row), "SYN01", at("2026-12-31T20:59:00Z")),
    "Buy by Thu, Dec 31, 2026 to get $0.2745 a share, paid Fri, Jan 29, 2027.",
  );
  // After that close it is too late, even though the ex-date is still ahead.
  assert.equal(dividendText(list(row), "SYN01", at("2026-12-31T21:00:00Z")), "None announced.");
});

test("a later dividend takes over, with a special one sharing its date", () => {
  const stored = list(
    { ...row, ex_date: "2027-04-05", payable_date: null, rate: 30, special: true },
    { ...row, ex_date: "2027-04-05", payable_date: null, rate: 1 },
    row,
    { ...row, symbol: "SYN02", ex_date: "2027-01-05" },
  );
  const text = "Buy by Fri, Apr 2, 2027 to get $30.00 special and $1.00 a share.";
  assert.equal(dividendText(stored, "SYN01", at("2027-01-02T12:00:00Z")), text);
  assert.equal(dividendText(stored, "SYN01", at("2027-01-09T12:00:00Z")), `${text} This list is old; the daily fetch may have stopped.`);
});

test("past the calendar's years it says before the ex-date", () => {
  assert.match(dividendText(list({ ...row, ex_date: "2040-03-05" }), "SYN01", at("2026-12-30T23:00:00Z")),
    /^Buy before Mon, Mar 5, 2040 /);
});

test("anything unexpected is refused whole", () => {
  assert.equal(readDividends(null), null);
  const good = { fetched_at: "2026-12-30T22:00:00Z", rows: [row] };
  for (const bad of [
    undefined, [], "x", {}, { ...good, fetched_at: "soon" }, { ...good, rows: {} }, { ...good, rows: [null] },
    ...[{ ex_date: "2026-13-45" }, { ex_date: 5 }, { payable_date: undefined }, { rate: 0 }, { rate: "1" },
      { rate: Infinity }, { special: 0 }, { symbol: null }].map((change) => ({ ...good, rows: [row, { ...row, ...change }] })),
  ]) assert.equal(readDividends(bad), undefined, JSON.stringify(bad));
});
