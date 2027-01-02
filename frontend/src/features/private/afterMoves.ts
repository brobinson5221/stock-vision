// What one stock did in the sessions after earlier moves like its latest one. History, not a forecast.
import type { Day } from "./backtest";
import { addDays, easternDate, formatDay, INTERVAL, previousSession, sessionOn } from "./market.ts";
import { splitFactor, splitsAreOld, type Splits } from "./splits.ts";

/** Smaller daily moves (a fraction) are not a jump or drop. */
const MIN_MOVE = 0.02;
/** A similar move is this many times as big, or more, and at most `FAR` times. */
const NEAR = 2 / 3;
const FAR = 1.5;
const LATER = [1, 3, 5];
/** Fewer cases than this get no summary. */
export const ENOUGH = 3;
/** The split list reaches this far back from its fetch (BEFORE in publish_splits.py). */
const SPLIT_DAYS = 90;
/** So a move exactly at a limit is not lost to binary rounding. */
const SLACK = 1e-9;

export interface After {
  sessions: number;
  count: number;
  rose: number;
  fell: number;
  /** Percents; absent below `ENOUGH` cases. */
  summary?: { middle: number; worst: number; best: number };
}

export type AfterMoves =
  | { reason: string }
  | {
    day: string;
    /** All percents. `low` and `high` are sizes without a sign. */
    move: number;
    low: number;
    high: number;
    cases: number;
    /** The first day that could have been a case, and how many were looked at. */
    from: string;
    looked: number;
    after: After[];
  };

const percent = (fraction: number) => Math.round(fraction * 10000) / 100;

/** The last session that has closed, undefined past the calendar's years. */
function lastClosed(now: number) {
  const today = sessionOn(easternDate(now));
  if (today === "unavailable") return undefined;
  return today && now >= today.close ? today : previousSession(easternDate(now));
}

/**
 * One stock's split-adjusted changes over the finished sessions in `days` (oldest first, as readDailyCloses
 * returns it). A reason instead when the split list can't be trusted.
 */
export function finishedSessions(
  symbol: string, days: readonly Day[], splits: Splits | null | undefined, now: number,
): { reason: string } | {
  stored: Day[];
  nextSession: (index: number) => boolean;
  between: (from: number, to: number) => number | undefined;
  moveOn: (index: number) => number | undefined;
} {
  if (!splits) return { reason: "The stock split list isn’t available, so past moves can’t be checked." };
  if (splitsAreOld(splits, now)) return { reason: "The stock split list is out of date, so past moves can’t be checked." };
  // An older split would be missing from the list and read as a huge drop.
  const first = addDays(easternDate(Date.parse(splits.fetched_at)), -SPLIT_DAYS);
  // A session still open, or whose collection stopped early, has no closing price to compare. The 3:55 sweep
  // qualifies before the bell, so the clock has to be past the close as well.
  const stored = days.filter((day) => {
    const session = sessionOn(day.session_date);
    return day.session_date >= first && typeof session === "object" && session !== null && now >= session.close &&
      Date.parse(day.cutoff) >= session.close - INTERVAL;
  });
  const nextSession = (index: number) =>
    previousSession(stored[index].session_date)?.date === stored[index - 1].session_date;
  /** The change between two stored sessions, restated for splits. */
  const between = (from: number, to: number) => {
    const was = stored[from].closes.get(symbol);
    const is = stored[to].closes.get(symbol);
    return was === undefined || is === undefined ? undefined
      : Math.round((is / (was * splitFactor(splits, symbol, stored[from].session_date, stored[to].session_date)) - 1) * 1e10) / 1e10;
  };
  const moveOn = (index: number) => (nextSession(index) ? between(index - 1, index) : undefined);

  return { stored, nextSession, between, moveOn };
}

export function afterMoves(symbol: string, days: readonly Day[], splits: Splits | null | undefined, now: number): AfterMoves {
  const sessions = finishedSessions(symbol, days, splits, now);
  if ("reason" in sessions) return sessions;
  const { stored, nextSession, between, moveOn } = sessions;
  const last = stored.length - 1;
  // A failed reload or a missed sweep leaves an older day last, whose move is not the latest one.
  const closed = lastClosed(now)?.date;
  if (!closed) return { reason: "Market calendar unavailable, so sessions can’t be compared." };
  if (last >= 0 && stored[last].session_date < closed) {
    return { reason: `The closing prices for ${formatDay(closed)} aren’t stored, so the latest move can’t be judged.` };
  }
  const latest = last > 0 ? moveOn(last) : undefined;
  if (latest === undefined) {
    return { reason: "Not enough days yet: the last two finished sessions are both needed for this stock." };
  }
  const size = Math.abs(latest);
  if (size < MIN_MOVE - SLACK) {
    return {
      reason: `The last finished day’s change, on ${formatDay(stored[last].session_date)}, was under ${percent(MIN_MOVE)}%, so there is no jump or drop to compare.`,
    };
  }
  const cases: number[] = [];
  let looked = 0;
  for (let index = 1; index < last; index += 1) {
    const move = moveOn(index);
    if (move === undefined) continue;
    looked += 1;
    if (Math.sign(move) === Math.sign(latest) && Math.abs(move) >= size * NEAR - SLACK && Math.abs(move) <= size * FAR + SLACK) {
      cases.push(index);
    }
  }
  if (looked === 0) return { reason: "Not enough days yet: no earlier daily change is stored for this stock." };

  const after = LATER.map((sessions): After => {
    const changes = cases.flatMap((index) => {
      // Stops before the move being judged, and never counts across a session that wasn't stored.
      const end = index + sessions;
      if (end >= last) return [];
      for (let step = index + 1; step <= end; step += 1) if (!nextSession(step)) return [];
      return between(index, end) ?? [];
    }).sort((a, b) => a - b);
    const count = changes.length;
    const middle = (changes[Math.floor((count - 1) / 2)] + changes[Math.ceil((count - 1) / 2)]) / 2;
    return {
      sessions, count,
      rose: changes.filter((value) => value > 0).length,
      fell: changes.filter((value) => value < 0).length,
      ...(count >= ENOUGH && {
        summary: { middle: percent(middle), worst: percent(changes[0]), best: percent(changes[count - 1]) },
      }),
    };
  });
  return {
    day: stored[last].session_date, move: percent(latest), low: percent(size * NEAR), high: percent(size * FAR),
    cases: cases.length, from: stored[1].session_date, looked, after,
  };
}
