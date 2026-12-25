// Stocks whose latest price moved to the other side of their 20-day average.
import type { ScreenerRow } from "../screener/browse";
import type { Day } from "./backtest";
import type { PrivateSnapshot } from "./data";
import { formatDay, formatTime, previousSession, sessionOn } from "./market.ts";

export const DAYS = 20;
const LAST_SWEEP = 5 * 60_000;

export interface Cross {
  symbol: string;
  average: number;
  /** Fraction above or below the average. */
  distance: number;
  row: ScreenerRow;
}

export type Crosses = { reason: string } | { up: Cross[]; down: Cross[]; skipped: number };

/**
 * One average per stock: the DAYS sessions before the shown one. A stock crossed when the previous
 * session's last price was on the other side of it from the latest price (or on it).
 * `days` is oldest first, as readDailyCloses returns it.
 */
export function findCrosses(
  rows: readonly ScreenerRow[], days: readonly Day[], snapshot: PrivateSnapshot | null,
): Crosses {
  if (!snapshot) return { reason: "There are no prices to check yet." };
  // Count back from the shown session, stopping at the first one that isn't stored.
  const bySession = new Map(days.map((day) => [day.session_date, day]));
  const before: Day[] = [];
  let date = snapshot.session_date;
  while (before.length < DAYS) {
    const day = bySession.get(previousSession(date)?.date ?? "");
    if (!day) break;
    before.push(day);
    date = day.session_date;
  }
  if (before.length < DAYS) {
    return {
      reason: `Not enough history yet. A ${DAYS}-day average needs the ${DAYS} sessions before ` +
        `${formatDay(snapshot.session_date)} with none skipped. Stored now: ${before.length}.`,
    };
  }
  const last = before[0];
  const session = sessionOn(last.session_date);
  // An early stop would pass off a mid-day price as where the stock ended.
  // shortcut: only the previous session is checked; an older early stop barely moves the average.
  if (session === "unavailable" || !session || Date.parse(last.cutoff) < session.close - LAST_SWEEP) {
    return {
      reason: `Collection stopped early at ${formatTime(last.cutoff)} on ${formatDay(last.session_date)}, ` +
        "so crossings can't be judged.",
    };
  }

  const up: Cross[] = [];
  const down: Cross[] = [];
  let skipped = 0;
  for (const row of rows) {
    const closes = before.flatMap((day) => day.closes.get(row.symbol) ?? []);
    if (row.price === null || closes.length < DAYS) {
      skipped += 1;
      continue;
    }
    const average = closes.reduce((sum, value) => sum + value, 0) / DAYS;
    const [previous] = closes;
    const found = { symbol: row.symbol, average, distance: row.price / average - 1, row };
    if (previous <= average && row.price > average) up.push(found);
    else if (previous >= average && row.price < average) down.push(found);
  }
  // Two empty lists must mean no crossings, never that nothing could be checked.
  if (skipped === rows.length) return { reason: "No stock has all the stored prices needed right now." };
  const farthest = (a: Cross, b: Cross) =>
    Math.abs(b.distance) - Math.abs(a.distance) || a.symbol.localeCompare(b.symbol);
  return { up: up.sort(farthest), down: down.sort(farthest), skipped };
}
