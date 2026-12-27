// The "Today" view's lists, worked out from the latest session's collected prices.
import type { ScreenerRow } from "../screener/browse";
import type { Histories } from "./history.ts";

const TOP = 25;

export type TodayHistory = (Histories & { cutoff: string }) | null | undefined;
export type TodaySnapshot = { session_date: string; cutoff: string } | null;

/** Why the collected prices can't be read against the shown ones, or nothing when they can. */
export function historyProblem(history: TodayHistory, snapshot: TodaySnapshot): string | undefined {
  if (history === null) return "Price lines are unavailable right now.";
  if (!snapshot) return "No private snapshot has been published yet.";
  if (!history || history.cutoff !== snapshot.cutoff) return "Loading collected prices…";
  if (history.session_date !== snapshot.session_date) {
    return "Collected prices are from another session than the shown prices.";
  }
  return undefined;
}

/** Whether the held inputs are out of date. Comparison prices load on their own, often after the lines. */
export function outdated<T extends { history: unknown; rows: unknown; baselines: unknown; moves?: unknown }>(held: T | undefined, next: T): boolean {
  return held === undefined || held.history !== next.history || held.rows !== next.rows || held.baselines !== next.baselines ||
    held.moves !== next.moves;
}

export interface Recovery {
  row: ScreenerRow;
  now: number;
  low: number;
  /** Fraction of the low. */
  climb: number;
}

export function findRecoveries(
  rows: readonly ScreenerRow[], history: TodayHistory, snapshot: TodaySnapshot,
): { reason: string } | { total: number; stocks: Recovery[] } {
  const reason = historyProblem(history, snapshot);
  if (reason) return { reason };
  const found: Recovery[] = [];
  let compared = 0;
  for (const row of rows) {
    const today = history!.bySymbol.get(row.symbol)?.today;
    const now = row.price;
    // The last collected price must be the shown one, and one price alone has no climb.
    if (now === null || !today || today.length < 2 || today[today.length - 1] !== now) continue;
    compared += 1;
    const low = Math.min(...today);
    if (now > low) found.push({ row, now, low, climb: (now - low) / low });
  }
  // An empty list must mean nothing climbed, never that nothing could be checked.
  if (compared === 0) return { reason: "There are no earlier collected prices to compare yet." };
  found.sort((a, b) => b.climb - a.climb || a.row.symbol.localeCompare(b.row.symbol));
  return { total: found.length, stocks: found.slice(0, TOP) };
}
