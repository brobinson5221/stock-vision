// Pairs of stocks that usually move together but have not lately. No React, so node can test it.
import { correlation, dailyMoves, MIN_MOVES } from "./alike.ts";
import type { Day } from "./backtest.ts";
import { previousSession } from "./market.ts";
import type { Splits } from "./splits";

export const RECENT = 10;
export const ALIKE = 0.6;
/** The two changes differ by at least this much, and by this many times what is usual for the pair. */
export const MIN_GAP = 0.05;
export const TIMES = 2;
const TOP = 10;

export interface Pair {
  /** The one that did better lately. */
  first: string;
  second: string;
  firstChange: number;
  secondChange: number;
  /** Correlation of the two stocks' moves before the recent ones. */
  likeness: number;
  /** Usual difference between the two over RECENT days. */
  usual: number;
}

export type DriftList =
  | { reason: string }
  /** `from` is the close the recent changes start at. */
  | { from: string; to: string; pairs: Pair[] };

/** Sample standard deviation. */
function spread(values: readonly number[]): number {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1));
}

/** `days` is oldest first. `among` limits the answer to stocks still listed. */
export function findDrifted(
  days: readonly Day[], splits: Splits | null | undefined, among: ReadonlySet<string>, now: number,
): DriftList {
  const moves = dailyMoves(days, splits, now);
  const needed = MIN_MOVES + RECENT;
  if (moves.length < needed) {
    return { reason: `Not enough history yet: this needs ${needed} daily moves, and ${moves.length} ${moves.length === 1 ? "is" : "are"} stored.` };
  }
  const recent = moves.slice(-RECENT);
  const earlier = moves.slice(0, -RECENT);
  // Ten moves with a day missing among them would not be the last ten sessions.
  if (recent.some((day, at) => at > 0 && previousSession(day.session_date)?.date !== recent[at - 1].session_date)) {
    return { reason: `The last ${RECENT} sessions aren’t all stored in full, so recent moves can’t be compared.` };
  }
  const from = previousSession(recent[0].session_date)!.date;
  const to = recent[RECENT - 1].session_date;
  const start = days.find((day) => day.session_date === from)!.closes;
  const end = days.find((day) => day.session_date === to)!.closes;

  // A stock with a recent day missing, or a split, is left out.
  const stocks = [...among].sort().flatMap((symbol) => recent.every((day) => day.bySymbol.has(symbol))
    ? [{ symbol, change: end.get(symbol)! / start.get(symbol)! - 1, moves: earlier.map((day) => day.bySymbol.get(symbol)) }]
    : []);
  const found: Pair[] = [];
  let checkable = false;
  for (let a = 0; a < stocks.length; a += 1) {
    for (let b = a + 1; b < stocks.length; b += 1) {
      const [one, two] = [stocks[a], stocks[b]];
      const gap = Math.abs(one.change - two.change);
      // The cheap test first: most pairs never need their history read.
      if (checkable && gap < MIN_GAP) continue;
      const shared: [number, number][] = [];
      one.moves.forEach((value, at) => {
        const other = two.moves[at];
        if (value !== undefined && other !== undefined) shared.push([value, other]);
      });
      if (shared.length < MIN_MOVES) continue;
      checkable = true;
      if (gap < MIN_GAP) continue;
      const likeness = correlation(shared);
      if (likeness === null || likeness < ALIKE) continue;
      const usual = spread(shared.map(([x, y]) => x - y)) * Math.sqrt(RECENT);
      if (gap < TIMES * usual) continue;
      const [first, second] = one.change > two.change ? [one, two] : [two, one];
      found.push({
        first: first.symbol, second: second.symbol,
        firstChange: first.change, secondChange: second.change, likeness, usual,
      });
    }
  }
  // An empty list must mean no pair drifted, never that no pair could be checked.
  if (!checkable) {
    return { reason: `No two stocks have both the last ${RECENT} days and ${MIN_MOVES} earlier ones to compare.` };
  }
  // Most unusual first. Two stocks that never differed have no usual gap, so the wider one leads.
  const unusual = ({ firstChange, secondChange, usual }: Pair) => (firstChange - secondChange) / Math.max(usual, 1e-9);
  found.sort((x, y) => unusual(y) - unusual(x) || x.first.localeCompare(y.first) || x.second.localeCompare(y.second));
  // One row a stock, so one big mover doesn't fill the list with its whole sector.
  const taken = new Set<string>();
  const pairs = found.filter(({ first, second }) => {
    if (taken.has(first) || taken.has(second)) return false;
    taken.add(first);
    taken.add(second);
    return true;
  });
  return { from, to, pairs: pairs.slice(0, TOP) };
}
