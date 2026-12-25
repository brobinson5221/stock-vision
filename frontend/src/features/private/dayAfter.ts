// The previous session's biggest moves, and what each of those stocks has done since.
import type { ScreenerRow } from "../screener/browse";
import type { Day } from "./backtest.ts";
import { INTERVAL, previousSession } from "./market.ts";

const TOP = 20;

export interface DayAfter {
  symbol: string;
  /** Fraction: the previous session's move. */
  move: number;
  /** The previous session's last price. */
  then: number;
  now: number;
  /** Fraction of `then`. */
  since: number;
  /** The loaded row, which says when its price is from. */
  row: ScreenerRow;
}

export type DayAfters =
  | { reason: string }
  | { from: Day; to: Day; up: DayAfter[]; down: DayAfter[] };

// Rounded so that no move reads as a tiny rise or fall.
const fraction = (now: number, then: number) => Math.round(((now - then) / then) * 1e10) / 1e10;

export function findDayAfter(
  rows: readonly ScreenerRow[], days: readonly Day[], sessionDate: string,
): DayAfters {
  const yesterday = previousSession(sessionDate);
  const earlier = yesterday && previousSession(yesterday.date);
  if (!yesterday || !earlier) return { reason: "Market calendar unavailable, so sessions can't be compared." };
  const [from, to] = [earlier, yesterday].map((session) => {
    const day = days.find(({ session_date }) => session_date === session.date);
    // Collection that stopped early has no last price for that session.
    return day && Date.parse(day.cutoff) >= session.close - INTERVAL ? day : undefined;
  });
  if (!from || !to) {
    return { reason: "This list needs the full prices of the two sessions before this one, and they aren't both stored." };
  }

  const moves: DayAfter[] = [];
  let compared = 0;
  for (const row of rows) {
    const { symbol, price: now } = row;
    const before = from.closes.get(symbol);
    const then = to.closes.get(symbol);
    if (now === null || before === undefined || then === undefined) continue;
    compared += 1;
    moves.push({ symbol, move: fraction(then, before), then, now, since: fraction(now, then), row });
  }
  if (compared === 0) return { reason: "No stock has usable prices to compare right now." };
  const largest = (a: DayAfter, b: DayAfter) => Math.abs(b.move) - Math.abs(a.move) || a.symbol.localeCompare(b.symbol);
  return {
    from,
    to,
    up: moves.filter(({ move }) => move > 0).sort(largest).slice(0, TOP),
    down: moves.filter(({ move }) => move < 0).sort(largest).slice(0, TOP),
  };
}
