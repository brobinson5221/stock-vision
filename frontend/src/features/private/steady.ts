// Stocks that climbed bit by bit through the session's collected prices, not in one jump.
import type { ScreenerRow } from "../screener/browse";
import { historyProblem, type TodayHistory, type TodaySnapshot } from "./today.ts";

const TOP = 25;
/** An hour of five-minute prices; fewer can't show a climb as steady. */
const POINTS = 12;
/** The smallest rise from the first collected price, as a fraction of it. */
const RISE = 0.01;

export interface Climber {
  row: ScreenerRow;
  now: number;
  first: number;
  /** Fraction of the first price. */
  rise: number;
  /** The largest single step up, as a share of the whole rise. */
  step: number;
}

function climber(row: ScreenerRow, today: readonly number[]): Climber | null {
  const first = today[0];
  const now = today[today.length - 1];
  const gain = now - first;
  if (gain / first < RISE) return null;
  let top = first;
  let step = 0;
  let fall = 0;
  for (let index = 1; index < today.length; index += 1) {
    step = Math.max(step, today[index] - today[index - 1]);
    top = Math.max(top, today[index]);
    fall = Math.max(fall, top - today[index]);
  }
  const halfway = (today[Math.floor((today.length - 1) / 2)] - first) / gain;
  // No step over a quarter of the rise, no fall over a third of it, and both halves of the day add to it.
  if (step > gain / 4 || fall > gain / 3 || halfway < 0.25 || halfway > 0.75) return null;
  return { row, now, first, rise: gain / first, step: step / gain };
}

export function findClimbers(
  rows: readonly ScreenerRow[], history: TodayHistory, snapshot: TodaySnapshot,
): { reason: string } | { total: number; stocks: Climber[] } {
  const reason = historyProblem(history, snapshot);
  if (reason) return { reason };
  const found: Climber[] = [];
  let compared = 0;
  for (const row of rows) {
    const today = history!.bySymbol.get(row.symbol)?.today;
    // The last collected price must be the shown one.
    if (row.price === null || !today || today.length < POINTS || today[today.length - 1] !== row.price) continue;
    compared += 1;
    const climb = climber(row, today);
    if (climb) found.push(climb);
  }
  // An empty list must mean nothing climbed steadily, never that nothing could be checked.
  if (compared === 0) return { reason: "There isn’t an hour of collected prices to compare yet." };
  found.sort((a, b) => b.rise - a.rise || a.row.symbol.localeCompare(b.row.symbol));
  return { total: found.length, stocks: found.slice(0, TOP) };
}
