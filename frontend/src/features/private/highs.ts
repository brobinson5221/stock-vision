// Stocks whose shown price is above, or below, every earlier collected price today or over the
// stored sessions.
import type { ScreenerRow } from "../screener/browse";
import type { Histories } from "./history.ts";

export interface Extreme {
  row: ScreenerRow;
  now: number;
  /** The highest (or lowest) earlier price. */
  before: number;
  /** Fraction of that price, positive for a high and negative for a low. */
  beyond: number;
}

export interface Extremes {
  high: Extreme[];
  low: Extreme[];
}

export type Highs =
  | { reason: string }
  | { day: Extremes; multi: Extremes; sessions: number };

export function findHighs(
  rows: readonly ScreenerRow[], history: (Histories & { cutoff: string }) | null | undefined,
  snapshot: { session_date: string; cutoff: string } | null,
): Highs {
  if (history === null) return { reason: "Price lines are unavailable right now." };
  if (!snapshot) return { reason: "No private snapshot has been published yet." };
  if (!history || history.cutoff !== snapshot.cutoff) return { reason: "Loading collected prices…" };
  if (history.session_date !== snapshot.session_date) {
    return { reason: "Collected prices are from another session than the shown prices." };
  }

  const sessions = new Set([...history.bySymbol.values()].flatMap((lines) => lines.weekDays)).size;
  const day: Extremes = { high: [], low: [] };
  const multi: Extremes = { high: [], low: [] };
  const add = (into: Extremes, row: ScreenerRow, now: number, earlier: number[]) => {
    const high = Math.max(...earlier);
    const low = Math.min(...earlier);
    if (now > high) into.high.push({ row, now, before: high, beyond: (now - high) / high });
    if (now < low) into.low.push({ row, now, before: low, beyond: (now - low) / low });
  };
  let compared = 0;
  for (const row of rows) {
    const lines = history.bySymbol.get(row.symbol);
    const now = row.price;
    // The last collected price must be the shown one, or "earlier" could include it or miss one.
    if (now === null || !lines || lines.today[lines.today.length - 1] !== now) continue;
    const today = lines.today.slice(0, -1);
    if (today.length) {
      compared += 1;
      add(day, row, now, today);
    }
    const past = lines.week.filter((_, index) => lines.weekDays[index] > 1);
    // Like the day list, nothing at the first sweep. A stock missing a stored session would be
    // measured over a shorter span.
    if (today.length && sessions > 1 && new Set(lines.weekDays.filter((back) => back > 1)).size === sessions - 1) {
      compared += 1;
      add(multi, row, now, [...past, ...today]);
    }
  }
  // Empty lists must mean no new highs or lows, never that nothing could be checked.
  if (compared === 0) return { reason: "There are no earlier collected prices to compare yet." };
  const largest = (a: Extreme, b: Extreme) =>
    Math.abs(b.beyond) - Math.abs(a.beyond) || a.row.symbol.localeCompare(b.row.symbol);
  for (const list of [day.high, day.low, multi.high, multi.low]) list.sort(largest);
  return { day, multi, sessions };
}
