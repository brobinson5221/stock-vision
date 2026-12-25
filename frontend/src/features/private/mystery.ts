// The mystery chart game: picking a round and keeping score. No DOM, so node can test it.
import type { Day } from "./backtest.ts";

export const MYSTERY_KEY = "stock-vision:mystery:v1";
export const MIN_SESSIONS = 3;
export const CHOICES = 4;

export interface Score {
  right: number;
  played: number;
  streak: number;
  best: number;
}

/** Damaged or impossible counts start the score over. */
export function cleanScore(value: unknown): Score {
  const { right, played, streak, best } = (value ?? {}) as Record<string, unknown>;
  const counts = [right, played, streak, best].map((count) =>
    typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : -1);
  const [r, p, s, b] = counts;
  if (counts.includes(-1) || r > p || s > b || b > r) return { right: 0, played: 0, streak: 0, best: 0 };
  return { right: r, played: p, streak: s, best: b };
}

export function addGuess({ right, played, streak, best }: Score, correct: boolean): Score {
  const next = correct ? streak + 1 : 0;
  return { right: right + Number(correct), played: played + 1, streak: next, best: Math.max(best, next) };
}

export interface Round {
  symbol: string;
  choices: string[];
  /** Each stored session's last collected price, oldest first. */
  values: number[];
  from: string;
  to: string;
}

/** A stock with enough stored sessions, other than the last one; null when there are too few to choose from. */
export function newRound(
  days: readonly Day[], symbols: readonly string[], previous?: string, random: () => number = Math.random,
): Round | null {
  const known = symbols.filter((symbol) => days.filter((day) => day.closes.has(symbol)).length >= MIN_SESSIONS);
  if (known.length < CHOICES) return null;
  const take = (from: string[]) => from.splice(Math.floor(random() * from.length), 1)[0];
  const symbol = take(known.filter((each) => each !== previous));
  const others = known.filter((each) => each !== symbol);
  const choices = Array.from({ length: CHOICES - 1 }, () => take(others));
  choices.splice(Math.floor(random() * CHOICES), 0, symbol);
  const stored = days.filter((day) => day.closes.has(symbol));
  return {
    symbol, choices, values: stored.map((day) => day.closes.get(symbol)!),
    from: stored[0].session_date, to: stored[stored.length - 1].session_date,
  };
}
