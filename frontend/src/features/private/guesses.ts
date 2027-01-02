// Up-or-down guesses on a session's close: what can be guessed, and settling it. No DOM, so node can test it.
import type { Day } from "./backtest.ts";
import { addDays, easternDate, INTERVAL, previousSession, sessionOn, type Session } from "./market.ts";
import { splitFactor, splitsCoverFrom, type Splits } from "./splits.ts";

export const GUESSES_KEY = "stock-vision:guesses:v1";
// shortcut: the score covers the newest 2000 picks; keep running totals if more should count.
export const GUESS_LIMIT = 2000;
/** The last sweep may still be publishing for this long after the close. */
export const SETTLE = 12 * 60_000;

export interface Guess {
  up: boolean;
  /** Fraction the close moved from the session before; absent until it is stored. */
  change?: number;
}

/** Keyed by "SYMBOL YYYY-MM-DD", the session whose close is guessed. */
export type Guesses = Record<string, Guess>;

export const guessId = (symbol: string, date: string) => `${symbol} ${date}`;
const ID = /^[A-Z][A-Z0-9.-]{0,9} (\d{4}-\d{2}-\d{2})$/;

/** A date like 2026-02-31 from an edited file would break the page that formats it. */
function realDate(id: string) {
  const date = ID.exec(id)?.[1];
  return date !== undefined && !Number.isNaN(Date.parse(`${date}T12:00:00Z`)) && addDays(date, 0) === date;
}

export function cleanGuesses(value: unknown): Guesses {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).flatMap(([id, guess]) => {
    const { up, change } = (guess ?? {}) as Record<string, unknown>;
    if (!realDate(id) || typeof up !== "boolean") return [];
    const settled = typeof change === "number" && Number.isFinite(change);
    return [[id, settled ? { up, change } : { up }]];
  }));
}

/** The next session that has not opened yet, so nothing of it is known. Undefined past the calendar. */
export function nextSession(now: number): Session | undefined {
  let date = easternDate(now);
  for (let step = 0; step < 15; step += 1, date = addDays(date, 1)) {
    const session = sessionOn(date);
    if (session === "unavailable") return undefined;
    if (session && session.open > now) return session;
  }
  return undefined;
}

/** Adds or changes a pick, dropping the oldest ones over the limit. */
export function addGuess(guesses: Guesses, symbol: string, date: string, up: boolean): Guesses {
  // A scored pick is history, even if this device's clock was set back.
  if (guesses[guessId(symbol, date)]?.change !== undefined) return guesses;
  const next = { ...guesses, [guessId(symbol, date)]: { up } };
  const ids = Object.keys(next);
  if (ids.length > GUESS_LIMIT) {
    ids.sort((a, b) => a.split(" ")[1].localeCompare(b.split(" ")[1]));
    for (const id of ids.slice(0, ids.length - GUESS_LIMIT)) delete next[id];
  }
  return next;
}

/** A session's stored prices, only once it ended and its last sweep is in. */
function closing(days: readonly Day[], date: string, fetched: number) {
  const session = sessionOn(date);
  if (!session || session === "unavailable" || fetched < session.close + SETTLE) return undefined;
  const day = days.find((each) => each.session_date === date);
  return day && Date.parse(day.cutoff) >= session.close - INTERVAL ? day.closes : undefined;
}

/**
 * Fills in the moves the stored closes can answer, restated for splits. The split list is kept for listed stocks only,
 * so others, and sessions it does not reach, stay unscored. The same object when there is nothing to fill.
 */
export function settle(
  guesses: Guesses, days: readonly Day[], fetched: number, splits: Splits, listed: ReadonlySet<string>,
): Guesses {
  const covered = splitsCoverFrom(splits);
  let next = guesses;
  for (const [id, guess] of Object.entries(guesses)) {
    if (guess.change !== undefined) continue;
    const [symbol, date] = id.split(" ");
    const before = previousSession(date);
    if (!before || before.date < covered || !listed.has(symbol)) continue;
    const was = closing(days, before.date, fetched)?.get(symbol);
    const is = closing(days, date, fetched)?.get(symbol);
    if (was === undefined || is === undefined) continue;
    next = { ...next, [id]: { ...guess, change: is / (was * splitFactor(splits, symbol, before.date, date)) - 1 } };
  }
  return next;
}

/** A settled pick that did not move counts neither way. */
export function score(guesses: Guesses): { right: number; counted: number; flat: number } {
  let right = 0;
  let counted = 0;
  let flat = 0;
  for (const { up, change } of Object.values(guesses)) {
    if (change === undefined) continue;
    if (change === 0) flat += 1;
    else {
      counted += 1;
      if (change > 0 === up) right += 1;
    }
  }
  return { right, counted, flat };
}
