// Stocks whose last collected price has risen, or fallen, several sessions in a row.
import type { ScreenerRow } from "../screener/browse";
import type { PrivateSnapshot } from "./data";
import type { Histories, History } from "./history";
import { previousSession, type CollectorDay } from "./market.ts";

export const MIN_STREAK = 3;
// shortcut: private_price_history holds 5 sessions, so a streak tops out at 4 days; read a longer
// daily-close view once one is live.
const SESSIONS = 5;

export interface Streak {
  symbol: string;
  days: number;
  /** The stored prices ran out before the streak did, so it may be longer. */
  orMore: boolean;
  /** Fraction, from the price before the streak to the latest. */
  change: number;
  row: ScreenerRow;
}

export type Streaks = { reason: string } | { sessions: number; up: Streak[]; down: Streak[] };

/**
 * How many sessions, counting the shown one, are stored with none skipped. The view numbers only
 * the sessions it holds, so a skipped day has to be found from the collector's records.
 * shortcut: a day the collector started but never published still looks stored; a history view with
 * session dates would close that.
 */
function unbroken(date: string, days: readonly CollectorDay[]): number {
  let count = 1;
  while (count < SESSIONS) {
    const before = previousSession(date);
    if (!before || !days.some((day) => day.session_date === before.date && day.status === "collecting")) break;
    date = before.date;
    count += 1;
  }
  return count;
}

/** The last stored price of each session, keyed 1 for the shown one. */
function closes({ week, weekDays }: History): Map<number, number> {
  // Values are in time order, so the last one of a session wins.
  return new Map(week.map((value, index) => [weekDays[index], value]));
}

export function findStreaks(
  rows: readonly ScreenerRow[], history: Histories | null | undefined, snapshot: PrivateSnapshot | null,
  days: readonly CollectorDay[],
): Streaks {
  if (history === undefined) return { reason: "Loading price history…" };
  if (history === null) return { reason: "Price history is unavailable right now." };
  if (!snapshot || history.session_date !== snapshot.session_date) {
    return { reason: "There is no price history for the shown prices yet." };
  }
  const sessions = unbroken(snapshot.session_date, days);
  if (sessions <= MIN_STREAK) {
    return {
      reason: `A ${MIN_STREAK}-day streak needs ${MIN_STREAK + 1} sessions of prices with none skipped. ` +
        `Stored now: ${sessions}.`,
    };
  }

  const up: Streak[] = [];
  const down: Streak[] = [];
  let compared = 0;
  for (const row of rows) {
    const stored = history.bySymbol.get(row.symbol);
    if (row.price === null || !stored) continue;
    const at = closes(stored);
    const known = (back: number) => (back <= sessions ? at.get(back) : undefined);
    const latest = known(1);
    const previous = known(2);
    if (latest === undefined || previous === undefined) continue;
    compared += 1;
    const direction = Math.sign(latest - previous);
    if (direction === 0) continue;
    let length = 1;
    let start = previous;
    let before = known(length + 2);
    while (before !== undefined && Math.sign(start - before) === direction) {
      start = before;
      length += 1;
      before = known(length + 2);
    }
    if (length < MIN_STREAK) continue;
    (direction > 0 ? up : down).push(
      { symbol: row.symbol, days: length, orMore: before === undefined, change: (latest - start) / start, row },
    );
  }
  // Two empty lists must mean no streaks, never that nothing could be checked.
  if (compared === 0) return { reason: "No stock has enough stored prices to check right now." };
  const longest = (a: Streak, b: Streak) =>
    b.days - a.days || Math.abs(b.change) - Math.abs(a.change) || a.symbol.localeCompare(b.symbol);
  return { sessions, up: up.sort(longest), down: down.sort(longest) };
}
