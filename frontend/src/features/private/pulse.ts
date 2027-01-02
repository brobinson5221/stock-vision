// How many S&P 500 stocks are up or down since the previous session's last collected price.
import type { ScreenerRow } from "../screener/browse";
import { baselineFor, type Baseline, type Baselines } from "./changes.ts";
import { indexRows, type PrivateSnapshot } from "./data.ts";
import { lastCloseSession } from "./gaps.ts";
import type { Histories } from "./history.ts";
import { OLDER_BAR } from "./market.ts";

export interface Pulse {
  close: Baseline;
  up: number;
  down: number;
  flat: number;
  /** The same up, unchanged and down stocks by size of move, biggest rise first. */
  sizes: { label: string; side: "gain" | "loss" | null; count: number }[];
  /** Stocks with no current price or no last close to compare. */
  missing: number;
  /** Counts at each collection today, over the same stocks throughout; null when too few to draw. */
  day: { stocks: number; up: number[]; down: number[] } | null;
}

/** Undefined when nothing can honestly be compared with the last close. */
export function marketPulse(
  rows: readonly ScreenerRow[], baselines: Baselines | null | undefined, snapshot: PrivateSnapshot | null,
  history: Histories | null | undefined,
): Pulse | undefined {
  const close = baselineFor(baselines, "close", snapshot);
  if (!snapshot || !close) return undefined;
  const before = lastCloseSession(snapshot.session_date, close);
  if (typeof before !== "object") return undefined;
  const lastClose = (symbol: string) =>
    (close.barEnds.get(symbol) ?? 0) >= before.close - OLDER_BAR ? close.prices.get(symbol) : undefined;

  let up = 0, down = 0, flat = 0;
  // Index 0 is under 1%, 1 is 1% to 2%, 2 is 2% to 3%, 3 is 3% or more.
  const rises = [0, 0, 0, 0], falls = [0, 0, 0, 0];
  // The tiny addition keeps a move of exactly 1%, 2% or 3% from rounding into the band below.
  const size = (price: number, last: number) => Math.min(3, Math.floor((100 * Math.abs(price - last)) / last + 1e-9));
  const members = indexRows(rows);
  for (const { symbol, price, older_bar } of members) {
    const last = lastClose(symbol);
    if (price === null || older_bar || last === undefined) continue;
    if (price > last) { up++; rises[size(price, last)]++; }
    else if (price < last) { down++; falls[size(price, last)]++; }
    else flat++;
  }
  if (up + down + flat === 0) return undefined;

  // The stored lines carry no times and skip missing prices, so only a stock with every
  // collection lines up with the others.
  const today = history?.session_date === snapshot.session_date
    ? members.flatMap(({ symbol }) => {
      const last = lastClose(symbol);
      const values = history.bySymbol.get(symbol)?.today;
      return last === undefined || !values ? [] : [{ last, values }];
    })
    : [];
  const points = today.reduce((most, { values }) => Math.max(most, values.length), 0);
  const complete = today.filter(({ values }) => values.length === points);
  const counts = (matches: (value: number, last: number) => boolean) =>
    Array.from({ length: points }, (_, at) => complete.filter(({ values, last }) => matches(values[at], last)).length);
  const day = points >= 2 && complete.length * 2 >= members.length
    ? { stocks: complete.length, up: counts((value, last) => value > last), down: counts((value, last) => value < last) }
    : null;

  const bands = ["under 1%", "1% to 2%", "2% to 3%", "3% or more"];
  const sizes: Pulse["sizes"] = [
    ...rises.map((count, at) => ({ label: `Up ${bands[at]}`, side: "gain" as const, count })).reverse(),
    { label: "Unchanged", side: null, count: flat },
    ...falls.map((count, at) => ({ label: `Down ${bands[at]}`, side: "loss" as const, count })),
  ];

  return { close, up, down, flat, sizes, missing: members.length - up - down - flat, day };
}
