// Stocks whose latest collected price sits near the top or bottom of the session's collected range.
import type { ScreenerRow } from "../screener/browse";
import { INTERVAL, sessionOn } from "./market.ts";
import { historyProblem, type TodayHistory, type TodaySnapshot } from "./today.ts";

const TOP = 25;
/** "Near" is within this share of the day's range from the high or the low. */
const NEAR = 0.1;

export interface Finish {
  row: ScreenerRow;
  now: number;
  low: number;
  high: number;
  /** 0 at the low, 1 at the high. */
  place: number;
}

export type FinishList = { total: number; stocks: Finish[] };

/** Whether the shown prices are the session's last, or why they are not. */
export function dayState(
  now: number, snapshot: NonNullable<TodaySnapshot>,
): "finished" | "open" | "stopped early" {
  const session = sessionOn(snapshot.session_date);
  if (!session || session === "unavailable" || now < session.close) return "open";
  return Date.parse(snapshot.cutoff) >= session.close - INTERVAL ? "finished" : "stopped early";
}

export function findFinishes(
  rows: readonly ScreenerRow[], history: TodayHistory, snapshot: TodaySnapshot,
): { reason: string } | { strong: FinishList; weak: FinishList } {
  const reason = historyProblem(history, snapshot);
  if (reason) return { reason };
  const found: Finish[] = [];
  let compared = 0;
  for (const row of rows) {
    const today = history!.bySymbol.get(row.symbol)?.today;
    const now = row.price;
    // The last collected price must be the shown one, and a flat day has no near or far end.
    if (now === null || !today || today[today.length - 1] !== now) continue;
    const low = Math.min(...today);
    const high = Math.max(...today);
    if (high === low) continue;
    compared += 1;
    found.push({ row, now, low, high, place: (now - low) / (high - low) });
  }
  // An empty list must mean nothing is near an end, never that nothing could be checked.
  if (compared === 0) return { reason: "There are no earlier collected prices to compare yet." };
  // Ties at an end are common, so the wider day comes first.
  const width = (item: Finish) => (item.high - item.low) / item.low;
  const list = (near: (item: Finish) => number): FinishList => {
    const all = found.filter((item) => near(item) <= NEAR)
      .sort((a, b) => near(a) - near(b) || width(b) - width(a) || a.row.symbol.localeCompare(b.row.symbol));
    return { total: all.length, stocks: all.slice(0, TOP) };
  };
  return { strong: list((item) => 1 - item.place), weak: list((item) => item.place) };
}
