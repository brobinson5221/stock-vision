// How what each saved filter matched about a month ago has done since.
import type { ScreenerRow } from "../screener/browse";
import type { SavedFilter } from "../screener/filters";
import { backtest, usableSplits, type Day } from "./backtest.ts";
import { addDays } from "./market.ts";
import type { Splits } from "./splits.ts";

const MONTH_DAYS = 30;
// The settings `backtest` is known to judge. A filter holding another would be scored without it.
const JUDGED = new Set(["name", "q", "sector", "ranges", "sortBy", "sortDir"]);

export type Score =
  | { name: string; reason: string }
  | { name: string; picks: number; average: number; rose: number; missing: number };

export type Scores =
  | { reason: string }
  | {
    from: Day;
    to: Day;
    sessions: number;
    /** False when no stored session is about a month old. */
    month: boolean;
    /** Null when no screen could be scored. */
    market: number | null;
    scores: Score[];
  };

const set = (value: unknown) =>
  (typeof value === "object" && value !== null ? Object.keys(value).length > 0 : Boolean(value));

/** `days` is oldest first. */
export function screenScores(
  filters: readonly SavedFilter[], rows: readonly ScreenerRow[], days: readonly Day[],
  splits: Splits | null | undefined, now: number,
): Scores {
  const to = days[days.length - 1];
  if (days.length < 2) return { reason: "At least two stored sessions are needed." };
  const target = addDays(to.session_date, -MONTH_DAYS);
  const start = days.findIndex(({ session_date }) => session_date >= target);
  const from = days[start];
  if (from === to) return { reason: "No earlier session from the past month is stored." };
  const checked = usableSplits(splits, from.session_date, now);
  // An unnoticed split would read as a huge gain or loss.
  if (!checked) return { reason: "Stock splits couldn’t be checked for these days, so no filter is scored." };

  let market: number | null = null;
  const scores = filters.map((filter): Score => {
    const { name } = filter;
    if (Object.entries(filter).some(([key, value]) => !JUDGED.has(key) && set(value))) {
      return { name, reason: "This filter uses a setting that can’t be tested on past days." };
    }
    const result = backtest(filter, rows, days, start, checked);
    if ("reason" in result) return { name, reason: result.reason };
    market = result.market;
    const { picks, average, rose, missing } = result;
    return { name, picks: picks.length, average, rose, missing };
  });
  return {
    from, to, sessions: days.length - 1 - start,
    // A weekend and a holiday can push the first session a few days past the month.
    month: from.session_date <= addDays(target, 4),
    market, scores,
  };
}
