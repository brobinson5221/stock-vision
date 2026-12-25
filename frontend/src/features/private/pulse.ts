// How many S&P 500 stocks are up or down since the previous session's last collected price.
import type { ScreenerRow } from "../screener/browse";
import { baselineFor, type Baseline, type Baselines } from "./changes.ts";
import type { PrivateSnapshot } from "./data.ts";
import { lastCloseSession } from "./gaps.ts";
import type { Histories } from "./history.ts";
import { OLDER_BAR } from "./market.ts";

export interface Pulse {
  close: Baseline;
  up: number;
  down: number;
  flat: number;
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
  for (const { symbol, price, older_bar } of rows) {
    const last = lastClose(symbol);
    if (price === null || older_bar || last === undefined) continue;
    if (price > last) up++;
    else if (price < last) down++;
    else flat++;
  }
  if (up + down + flat === 0) return undefined;

  // The stored lines carry no times and skip missing prices, so only a stock with every
  // collection lines up with the others.
  const today = history?.session_date === snapshot.session_date
    ? rows.flatMap(({ symbol }) => {
      const last = lastClose(symbol);
      const values = history.bySymbol.get(symbol)?.today;
      return last === undefined || !values ? [] : [{ last, values }];
    })
    : [];
  const points = today.reduce((most, { values }) => Math.max(most, values.length), 0);
  const complete = today.filter(({ values }) => values.length === points);
  const counts = (matches: (value: number, last: number) => boolean) =>
    Array.from({ length: points }, (_, at) => complete.filter(({ values, last }) => matches(values[at], last)).length);
  const day = points >= 2 && complete.length * 2 >= rows.length
    ? { stocks: complete.length, up: counts((value, last) => value > last), down: counts((value, last) => value < last) }
    : null;

  return { close, up, down, flat, missing: rows.length - up - down - flat, day };
}
