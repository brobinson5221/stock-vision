// Stocks trading above or below the range of their prices in the session's first half hour.
import type { ScreenerRow } from "../screener/browse";
import { sessionOn } from "./market.ts";
import type { TodaySnapshot } from "./today.ts";

const TOP = 25;
const HALF_HOUR = 30 * 60_000;
// Six sweeps fall in the half hour. One may be missed; a thinner range would show false breakouts.
const ENOUGH = 5;

export interface OpeningRange {
  session_date: string;
  bySymbol: Map<string, { low: number; high: number; prices: number }>;
}

/** Null on anything unexpected: the list then says it is unavailable. */
export function readOpeningRange(values: unknown): OpeningRange | null {
  if (!Array.isArray(values)) return null;
  const bySymbol: OpeningRange["bySymbol"] = new Map();
  let session_date = "";
  for (const value of values as Record<string, unknown>[]) {
    const { symbol, low, high, prices } = value ?? {};
    if (typeof symbol !== "string" || typeof value.session_date !== "string" || typeof low !== "number" ||
      typeof high !== "number" || typeof prices !== "number" || !(low > 0 && high >= low)) return null;
    session_date = value.session_date;
    bySymbol.set(symbol, { low, high, prices });
  }
  return { session_date, bySymbol };
}

export interface Breakout {
  row: ScreenerRow;
  now: number;
  /** The end of the range the price is past. */
  level: number;
  /** Fraction of that level. */
  past: number;
}

export interface Side { total: number; stocks: Breakout[] }

export function findBreakouts(
  rows: readonly ScreenerRow[], snapshot: NonNullable<TodaySnapshot>, range: OpeningRange,
): { reason: string } | { left: number; above: Side; below: Side } {
  const session = sessionOn(snapshot.session_date);
  if (!session || session === "unavailable") return { reason: "Market calendar unavailable, so the first half hour is unknown." };
  if (Date.parse(snapshot.cutoff) <= session.open + HALF_HOUR) {
    return { reason: "The first half hour isn’t over. Breakouts show from the 10:05 AM ET prices." };
  }
  if (range.session_date !== snapshot.session_date) {
    return { reason: "No collected prices from this session’s first half hour." };
  }
  const above: Breakout[] = [];
  const below: Breakout[] = [];
  let compared = 0;
  for (const row of rows) {
    const found = range.bySymbol.get(row.symbol);
    const now = row.price;
    if (now === null || row.older_bar || !found || found.prices < ENOUGH) continue;
    compared += 1;
    if (now > found.high) above.push({ row, now, level: found.high, past: (now - found.high) / found.high });
    else if (now < found.low) below.push({ row, now, level: found.low, past: (now - found.low) / found.low });
  }
  // An empty list must mean nothing broke out, never that nothing could be checked.
  if (compared === 0) return { reason: "No stock has enough collected prices from the first half hour." };
  const side = (stocks: Breakout[]): Side => {
    stocks.sort((a, b) => Math.abs(b.past) - Math.abs(a.past) || a.row.symbol.localeCompare(b.row.symbol));
    return { total: stocks.length, stocks: stocks.slice(0, TOP) };
  };
  return { left: rows.length - compared, above: side(above), below: side(below) };
}
