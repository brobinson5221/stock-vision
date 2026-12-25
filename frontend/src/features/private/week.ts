// Stocks ranked by their move over the stored sessions, five at most.
import type { ScreenerRow } from "../screener/browse";
import type { Histories } from "./history";

const SHOWN = 20;

export interface WeekMover {
  symbol: string;
  from: number;
  now: number;
  /** Fraction of the starting price. */
  move: number;
  /** The loaded row, which says when its price is from. */
  row: ScreenerRow;
}

export type WeekMovers =
  | { reason: string }
  | { sessions: number; up: WeekMover[]; down: WeekMover[]; leftOut: number };

export function findWeekMovers(
  rows: readonly ScreenerRow[], history: Histories | null | undefined, sessionDate: string | undefined,
): WeekMovers {
  if (history === undefined) return { reason: "Loading price history…" };
  if (history === null) return { reason: "Price history is unavailable right now." };
  if (history.session_date !== sessionDate) {
    return { reason: "Price history is from another session than the shown prices." };
  }
  let sessions = 0;
  for (const { weekDays } of history.bySymbol.values()) sessions = Math.max(sessions, ...weekDays);
  if (sessions < 2) return { reason: "This view needs at least two stored sessions." };

  const movers: WeekMover[] = [];
  for (const row of rows) {
    const { symbol, price: now } = row;
    const found = history.bySymbol.get(symbol);
    // A stock that starts later would be ranked over a shorter period than the others.
    if (now === null || !found || found.weekDays[0] !== sessions) continue;
    const from = found.week[0];
    movers.push({ symbol, from, now, row, move: Math.round(((now - from) / from) * 1e10) / 1e10 });
  }
  if (movers.length === 0) return { reason: "No stock has usable prices to compare right now." };
  const largest = (a: WeekMover, b: WeekMover) => Math.abs(b.move) - Math.abs(a.move) || a.symbol.localeCompare(b.symbol);
  return {
    sessions,
    up: movers.filter((mover) => mover.move > 0).sort(largest).slice(0, SHOWN),
    down: movers.filter((mover) => mover.move < 0).sort(largest).slice(0, SHOWN),
    leftOut: rows.length - movers.length,
  };
}
