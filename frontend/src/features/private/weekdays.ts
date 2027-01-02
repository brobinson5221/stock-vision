// Whether one stock moved differently on some weekdays, and how easily chance explains it.
import { finishedSessions } from "./afterMoves.ts";
import type { Day } from "./backtest";
import type { Splits } from "./splits";

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
/** Fewer changes than this on any weekday and there is nothing to compare. */
export const FEWEST = 8;
/** Chance making differences this large less often than this counts as more than usual chance. */
export const RARE = 0.05;

export interface Weekday {
  name: string;
  count: number;
  rose: number;
  /** Percent. */
  average: number;
}

export type Weekdays =
  | { reason: string }
  | { days: Weekday[]; from: string; to: string; chance: number };

/**
 * How often five weekdays drawn from the same days would differ this much: the Kruskal-Wallis test, which
 * ranks the changes so one wild day cannot decide it. With five groups its chi-square tail has this closed form.
 */
export function chanceOf(groups: readonly (readonly number[])[]): number {
  if (groups.length !== 5 || groups.some((group) => group.length === 0)) return 1;
  const values = groups.flat().sort((a, b) => a - b);
  const total = values.length;
  const ranks = new Map<number, number>();
  let ties = 0;
  for (let start = 0, end = 0; start < total; start = end) {
    while (values[end] === values[start]) end += 1;
    ranks.set(values[start], (start + end + 1) / 2);
    ties += (end - start) ** 3 - (end - start);
  }
  const correction = 1 - ties / (total ** 3 - total);
  if (!(correction > 0)) return 1; // Every change is the same.
  const spread = groups.reduce(
    (sum, group) => sum + group.reduce((rank, value) => rank + ranks.get(value)!, 0) ** 2 / group.length, 0);
  const half = Math.max(0, (12 / (total * (total + 1))) * spread - 3 * (total + 1)) / correction / 2;
  return Math.exp(-half) * (1 + half);
}

export function weekdayPatterns(
  symbol: string, days: readonly Day[], splits: Splits | null | undefined, now: number,
): Weekdays {
  const sessions = finishedSessions(symbol, days, splits, now);
  if ("reason" in sessions) return sessions;
  const { stored, moveOn } = sessions;
  const groups: number[][] = WEEKDAYS.map(() => []);
  const counted: string[] = [];
  for (let index = 1; index < stored.length; index += 1) {
    const move = moveOn(index);
    if (move === undefined) continue;
    const date = stored[index].session_date;
    groups[new Date(`${date}T12:00:00Z`).getUTCDay() - 1].push(move);
    counted.push(date);
  }
  const fewest = Math.min(...groups.map((group) => group.length));
  if (fewest < FEWEST) {
    return { reason: `Not enough days yet: each weekday needs ${FEWEST} daily changes, and one has ${fewest}.` };
  }
  return {
    from: counted[0],
    to: counted[counted.length - 1],
    chance: chanceOf(groups),
    days: groups.map((group, index) => ({
      name: WEEKDAYS[index],
      count: group.length,
      rose: group.filter((move) => move > 0).length,
      average: Math.round((group.reduce((sum, move) => sum + move, 0) / group.length) * 10000) / 100,
    })),
  };
}
