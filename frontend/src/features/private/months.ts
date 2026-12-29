// Stocks ranked by their move over one or three months of stored daily prices.
import type { ScreenerRow } from "../screener/browse";
import type { Day } from "./backtest";
import { formatDay } from "./market.ts";
import { splitsAreOld, type Splits } from "./splits.ts";
import type { WeekMover } from "./week";

const SHOWN = 20;
// A weekend or holiday can put the first session after the date wanted; more than this is missing history.
const SLACK_DAYS = 5;

export type PeriodMovers =
  | { reason: string }
  | { since: string; up: WeekMover[]; down: WeekMover[]; leftOut: number };

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * `span` is in calendar days, not sessions: storage keeps 90 days, which can hold as few as 60 sessions.
 * `stored` is oldest first, as readDailyCloses returns it.
 */
export function findPeriodMovers(
  rows: readonly ScreenerRow[], stored: readonly Day[], splits: Splits | null | undefined,
  sessionDate: string | undefined, span: number, now: number,
): PeriodMovers {
  if (!sessionDate) return { reason: "No private snapshot has been published yet." };
  // Without current splits a 4-for-1 would rank as a 75% fall.
  if (splits === undefined) return { reason: "No stock split list is loaded yet, so these moves can’t be checked." };
  if (splits === null) return { reason: "Stock split data is unavailable, so these moves can’t be checked." };
  if (splitsAreOld(splits, now)) return { reason: "Stock split data is out of date, so these moves can’t be checked." };

  const earlier = stored.filter((day) => day.session_date < sessionDate);
  const wanted = addDays(sessionDate, -span);
  const latest = addDays(wanted, SLACK_DAYS);
  // A fetch lists splits from 90 days before it ran; one day of margin for its UTC timestamp.
  const covered = addDays(splits.fetched_at.slice(0, 10), -91);
  const start = earlier.find((day) => day.session_date >= wanted && day.session_date >= covered);
  if (!start || start.session_date > latest) {
    if (earlier.some((day) => day.session_date >= wanted && day.session_date <= latest)) {
      return { reason: "Stock split data does not reach back far enough, so these moves can’t be checked." };
    }
    const first = earlier[0]?.session_date;
    const short = `Not enough stored days yet. This view compares with prices from about ${formatDay(wanted)}`;
    if (!first) return { reason: `${short}, and no earlier day is stored.` };
    if (first <= latest) return { reason: `No stored day is near ${formatDay(wanted)}, so there is nothing to compare with.` };
    return { reason: `${short}; stored days start ${formatDay(first)}. It fills in around ${formatDay(addDays(first, span))}.` };
  }

  const factors = new Map<string, number>();
  for (const { symbol, ex_date, old_rate, new_rate } of splits.rows) {
    // The start day's price already has any split that took effect that day.
    if (ex_date > start.session_date && ex_date <= sessionDate) {
      factors.set(symbol, (factors.get(symbol) ?? 1) * (old_rate / new_rate));
    }
  }
  const movers: WeekMover[] = [];
  for (const row of rows) {
    const { symbol, price } = row;
    const close = start.closes.get(symbol);
    if (price === null || close === undefined) continue;
    const from = close * (factors.get(symbol) ?? 1);
    movers.push({ symbol, from, now: price, row, move: Math.round(((price - from) / from) * 1e10) / 1e10 });
  }
  if (movers.length === 0) return { reason: "No stock has usable prices to compare right now." };
  const largest = (a: WeekMover, b: WeekMover) => Math.abs(b.move) - Math.abs(a.move) || a.symbol.localeCompare(b.symbol);
  return {
    since: start.session_date,
    up: movers.filter((mover) => mover.move > 0).sort(largest).slice(0, SHOWN),
    down: movers.filter((mover) => mover.move < 0).sort(largest).slice(0, SHOWN),
    leftOut: rows.length - movers.length,
  };
}
