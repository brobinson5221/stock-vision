// What colours each block of the stock blocks. No browser code, so node can test it.
import type { ScreenerRow } from "../screener/browse";
import { baselineFor, withChange, type Baselines } from "./changes.ts";
import type { PrivateSnapshot } from "./data.ts";
import type { Histories } from "./history.ts";
import { relativeStrength, sectorMoves } from "./sectors.ts";

/** `move` measures are up or down; the others are only smaller or larger. */
export const MEASURES = [
  { id: "close", label: "Change since last close", move: true },
  { id: "today", label: "Change today, from the first collected price", move: true },
  { id: "market", label: "vs S&P 500 since last close", move: true },
  { id: "week", label: "Change over the stored sessions", move: true },
  { id: "pe", label: "P/E ratio", move: false },
  { id: "cap", label: "Market cap", move: false },
] as const;

export type Measure = (typeof MEASURES)[number]["id"];

const round = (value: number) => Math.round(value * 100) / 100;

/** Each stock's value; a stock that cannot honestly be measured is left out. */
export function measureValues(
  measure: Measure, rows: readonly ScreenerRow[], baselines: Baselines | null | undefined,
  history: Histories | null | undefined, snapshot: PrivateSnapshot | null,
): Map<string, number> {
  const values = new Map<string, number>();
  const add = (symbol: string, value: number | null | undefined) => {
    if (value !== null && value !== undefined) values.set(symbol, value);
  };
  if (measure === "pe") for (const row of rows) add(row.symbol, row.pe_ratio);
  else if (measure === "cap") for (const row of rows) add(row.symbol, row.market_cap);
  else if (measure === "today") {
    const first = baselineFor(baselines, "movers", snapshot);
    if (first) for (const row of withChange(rows, first)) add(row.symbol, row.change_pct);
  } else if (measure === "week") {
    if (!history || history.session_date !== snapshot?.session_date) return values;
    let sessions = 0;
    for (const { weekDays } of history.bySymbol.values()) sessions = Math.max(sessions, ...weekDays);
    if (sessions < 2) return values;
    for (const { symbol, price } of rows) {
      const found = history.bySymbol.get(symbol);
      // The week view's rule: a stock that starts later covers a shorter period than the others.
      if (price === null || found?.weekDays[0] !== sessions) continue;
      add(symbol, round(((price - found.week[0]) / found.week[0]) * 100));
    }
  } else {
    const moves = sectorMoves(rows, baselines, snapshot);
    if (!moves) return values;
    if (measure === "close") for (const [symbol, change] of moves.changes) add(symbol, round(change));
    else for (const [symbol, { market }] of relativeStrength(rows, moves)) {
      add(symbol, market === undefined ? undefined : round(market));
    }
  }
  return values;
}

/** Which third of the shown values this one is in: 1 is the lowest. */
export function third(value: number, values: readonly number[]): 1 | 2 | 3 {
  const below = values.filter((other) => other < value).length / values.length;
  return below < 1 / 3 ? 1 : below < 2 / 3 ? 2 : 3;
}
