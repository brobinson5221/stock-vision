import assert from "node:assert/strict";
import { test } from "node:test";
import type { ScreenerRow } from "../../src/features/screener/browse.ts";
import { reportCard } from "../../src/features/private/reportCard.ts";

const stock = (values: Partial<ScreenerRow> = {}) => ({
  symbol: "AAA", sector: "Energy", pe_ratio: 10, revenue_growth: 5, net_margin: 20, debt_to_equity: 1, ...values,
}) as ScreenerRow;
const texts = (subject: ScreenerRow, others: ScreenerRow[]) =>
  reportCard(subject, [subject, ...others]).map(({ label, text }) => `${label}: ${text}`);

test("places count from the lowest P/E and debt, and the highest growth and profit", () => {
  const others = [
    stock({ pe_ratio: 5, revenue_growth: 9, net_margin: 30, debt_to_equity: 0 }),
    stock({ pe_ratio: 30, revenue_growth: -2, net_margin: -4, debt_to_equity: 3 }),
    stock({ sector: "Utilities", pe_ratio: 1, revenue_growth: 99, net_margin: 99, debt_to_equity: 0 }),
  ];
  assert.deepEqual(texts(stock(), others), [
    "Price: 2nd lowest of 3: P/E ratio 10",
    "Growth: 2nd highest of 3: sales growth 5%",
    "Profit: 2nd highest of 3: profit margin 20%",
    "Debt: 2nd lowest of 3: debt to equity 1",
  ]);
});

test("equal figures share a place and say so", () => {
  const others = [stock({ pe_ratio: 10, revenue_growth: 5 }), stock({ pe_ratio: 11, revenue_growth: 6 })];
  const [price, growth] = texts(stock(), others);
  assert.equal(price, "Price: Joint 1st lowest of 3: P/E ratio 10");
  assert.equal(growth, "Growth: Joint 2nd highest of 3: sales growth 5%");
});

test("a missing figure, a loss as P/E, and zero values", () => {
  const others = [stock(), stock(), stock()];
  const missing = texts(stock({ pe_ratio: -4, revenue_growth: null, net_margin: undefined, debt_to_equity: null }), others);
  assert.deepEqual(missing, [
    "Price: No P/E ratio to compare", "Growth: No sales growth to compare",
    "Profit: No profit margin to compare", "Debt: No debt to equity to compare",
  ]);
  assert.match(texts(stock({ pe_ratio: 0 }), others)[0], /No P\/E ratio/);
  assert.match(texts(stock({ debt_to_equity: 0 }), others)[3], /1st lowest of 4: debt to equity 0$/);
});

test("peers without a usable figure are not counted, and under three cannot be compared", () => {
  const others = [stock({ pe_ratio: -1 }), stock({ pe_ratio: null }), stock({ pe_ratio: 12 })];
  assert.equal(texts(stock(), others)[0], "Price: Too few in the sector to compare (P/E ratio 10)");
  assert.equal(texts(stock(), [...others, stock({ pe_ratio: 14 })])[0], "Price: 1st lowest of 3: P/E ratio 10");
});

test("an unclassified stock has no sector to stand in", () => {
  const unknown = stock({ sector: "Unclassified" });
  for (const line of texts(unknown, [unknown, unknown, unknown])) assert.match(line, /Too few in the sector/);
});

test("places past the third are worded correctly, including the teens", () => {
  const others = Array.from({ length: 130 }, (_, at) => stock({ pe_ratio: at + 1 }));
  const place = (pe: number) => reportCard(stock({ pe_ratio: pe + 0.5 }), others)[0].text.split(" ")[0];
  assert.deepEqual([0, 1, 2, 3, 10, 11, 12, 20, 110, 120].map(place),
    ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "111th", "121st"]);
});

test("no line advises", () => {
  for (const line of texts(stock(), [stock(), stock()])) assert.doesNotMatch(line, /good|bad|buy|sell|cheap|safe/i);
});
