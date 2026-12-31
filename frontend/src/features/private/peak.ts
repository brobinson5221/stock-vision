// How far each price is below its highest daily close of the past 90 days, across stock splits.
import type { ScreenerRow } from "../screener/browse";
import type { Day } from "./backtest";
import { splitsCoverFrom, type Splits } from "./splits.ts";

/** Fewer earlier closes than this and a "90-day high" would mislead. */
export const MIN_SESSIONS = 5;
/** 90 calendar days with holidays can hold as few as 59 sessions; under this the store is still filling. */
export const FULL_SESSIONS = 58;
const WINDOW_MS = 90 * 86_400_000;

/** The stored sessions before the shown one, within 90 days of it and no earlier than the split list covers. */
export function earlierDays(days: readonly Day[], session: string, splits?: Splits): Day[] {
  const window = new Date(Date.parse(session) - WINDOW_MS).toISOString().slice(0, 10);
  const covered = splits ? splitsCoverFrom(splits) : "";
  const from = covered > window ? covered : window;
  return days.filter((day) => day.session_date < session && day.session_date >= from);
}

/** Whether the saved days go back to about the start of the 90 days. `earlier` is oldest first. */
export function coversWindow(earlier: readonly Day[], session: string): boolean {
  // Five days of slack for a window that opens on a weekend or holiday.
  return earlier.length >= FULL_SESSIONS && Date.parse(earlier[0].session_date) <= Date.parse(session) - WINDOW_MS + 5 * 86_400_000;
}

/** Adds the percent below the high, zero or negative; a stock with too few closes keeps none. */
export function withPeak<Row extends ScreenerRow>(
  rows: readonly Row[], days: readonly Day[], splits: Splits, session: string,
): Row[] {
  const earlier = earlierDays(days, session, splits);
  return rows.map((row) => {
    const own = splits.rows.filter((split) => split.symbol === row.symbol && split.ex_date <= session);
    const closes = earlier.flatMap((day) => {
      const close = day.closes.get(row.symbol);
      // A split after that day: restate its price in the shown session's shares.
      return close === undefined ? [] : own.reduce(
        (price, split) => (split.ex_date > day.session_date ? (price * split.old_rate) / split.new_rate : price), close);
    });
    if (row.price === null || closes.length < MIN_SESSIONS) return { ...row, from_peak_pct: null };
    const below = Math.round((row.price / Math.max(...closes) - 1) * 1e6) / 1e4;
    return { ...row, from_peak_pct: below < 0 ? below : 0 };
  });
}
