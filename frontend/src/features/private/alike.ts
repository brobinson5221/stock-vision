// Which stocks' daily moves have been most like one stock's. No React, so node can test it.
import type { Day } from "./backtest.ts";
import { addDays, INTERVAL, previousSession, sessionOn } from "./market.ts";
import type { Splits } from "./splits";

export const MIN_MOVES = 30;
const TOP = 5;
// The split list reaches back 90 days; an older move could cross a split it no longer holds.
const SPAN_DAYS = 88;

/** One session's moves: each stock's change from the session before, less the middle change of all stocks. */
export interface Moves {
  session_date: string;
  bySymbol: Map<string, number>;
}

/** An unfinished session, or one whose collection stopped early, has no last price yet. */
function complete(day: Day, now: number): boolean {
  const session = sessionOn(day.session_date);
  return typeof session === "object" && session !== null && now >= session.close && Date.parse(day.cutoff) >= session.close - INTERVAL;
}

function middle(values: number[]): number {
  values.sort((a, b) => a - b);
  const half = values.length >> 1;
  return values.length % 2 ? values[half] : (values[half - 1] + values[half]) / 2;
}

/** `days` is oldest first, as readDailyCloses returns it. A missing session is skipped, never bridged. */
export function dailyMoves(days: readonly Day[], splits: Splits | null | undefined, now: number): Moves[] {
  // The list rolls forward with each fetch, even when no newer price has arrived.
  const newest = [days[days.length - 1]?.session_date ?? "", splits?.fetched_at.slice(0, 10) ?? ""].sort()[1];
  const oldest = newest ? addDays(newest, -SPAN_DAYS) : "";
  return days.slice(1).flatMap((day, index) => {
    const before = days[index];
    if (day.session_date < oldest || previousSession(day.session_date)?.date !== before.session_date ||
      !complete(before, now) || !complete(day, now)) return [];
    // Left out rather than restated, so already adjusted prices can't be adjusted twice.
    const split = new Set((splits?.rows ?? [])
      .filter(({ ex_date }) => ex_date > before.session_date && ex_date <= day.session_date)
      .map(({ symbol }) => symbol));
    const changes = [...day.closes].flatMap(([symbol, close]): [string, number][] => {
      const then = before.closes.get(symbol);
      return then === undefined || split.has(symbol) ? [] : [[symbol, close / then - 1]];
    });
    if (!changes.length) return [];
    const market = middle(changes.map(([, change]) => change));
    return [{ session_date: day.session_date, bySymbol: new Map(changes.map(([symbol, change]) => [symbol, change - market])) }];
  });
}

export interface Alike {
  symbol: string;
  /** Correlation of the two stocks' moves, above 0 and at most 1. */
  likeness: number;
  /** Days both rose more, both less, or both the same as the middle stock. */
  sameWay: number;
  days: number;
}

export type AlikeList =
  | { reason: string }
  | { from: string; to: string; days: number; matches: Alike[] };

/** Null when either side never varies. Also used by drift.ts. */
export function correlation(pairs: readonly (readonly [number, number])[]): number | null {
  const meanA = pairs.reduce((sum, [a]) => sum + a, 0) / pairs.length;
  const meanB = pairs.reduce((sum, [, b]) => sum + b, 0) / pairs.length;
  let both = 0;
  let squareA = 0;
  let squareB = 0;
  for (const [a, b] of pairs) {
    both += (a - meanA) * (b - meanB);
    squareA += (a - meanA) ** 2;
    squareB += (b - meanB) ** 2;
  }
  // Rounding leaves a flat series a tiny spread, so compare with a floor rather than 0.
  return squareA < 1e-20 || squareB < 1e-20 ? null : Math.min(1, both / Math.sqrt(squareA * squareB));
}

/** `among` limits the answer to stocks still listed. */
export function findAlike(
  days: readonly Day[], symbol: string, splits: Splits | null | undefined, among: ReadonlySet<string>, now: number,
): AlikeList {
  const moves = dailyMoves(days, splits, now);
  const own = moves.filter((day) => day.bySymbol.has(symbol));
  if (own.length < MIN_MOVES) {
    return {
      reason: `Not enough history yet: this needs ${MIN_MOVES} daily moves, ` +
        `and ${own.length} ${own.length === 1 ? "is" : "are"} stored for ${symbol}.`,
    };
  }
  const flat = own.map((day) => day.bySymbol.get(symbol)!);
  if (correlation(flat.map((value) => [value, value])) === null) {
    return { reason: `${symbol}'s move against the middle stock never changed, so there is nothing to compare.` };
  }
  const matches: Alike[] = [];
  let compared = 0;
  let most = 0;
  for (const other of among) {
    if (other === symbol) continue;
    const pairs = own.flatMap((day): [number, number][] => {
      const value = day.bySymbol.get(other);
      return value === undefined ? [] : [[day.bySymbol.get(symbol)!, value]];
    });
    most = Math.max(most, pairs.length);
    if (pairs.length < MIN_MOVES) continue;
    compared += 1;
    const likeness = correlation(pairs);
    if (likeness === null || likeness <= 0) continue;
    const sameWay = pairs.filter(([a, b]) => Math.sign(a) === Math.sign(b)).length;
    matches.push({ symbol: other, likeness, sameWay, days: pairs.length });
  }
  // An empty list must mean nothing moved alike, never that nothing could be checked.
  if (!compared) {
    return { reason: `This needs ${MIN_MOVES} daily moves on the same days as ${symbol}; the most any other stock has is ${most}.` };
  }
  matches.sort((a, b) => b.likeness - a.likeness || a.symbol.localeCompare(b.symbol));
  return { from: own[0].session_date, to: own[own.length - 1].session_date, days: own.length, matches: matches.slice(0, TOP) };
}
