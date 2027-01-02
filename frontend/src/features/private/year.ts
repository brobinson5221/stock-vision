// The "Year in review" view's records and rules: stocks opened, and how the owner's calls turned out. Browser only.
import type { ScreenerRow } from "../screener/browse";
import { entryId, isDay, JOURNAL_LIMIT, type JournalEntry } from "../screener/journal.ts";
import type { Guesses } from "./guesses.ts";
import { addDays } from "./market.ts";
import { splitFactor, splitsAreOld, splitsCoverFrom, type Splits } from "./splits.ts";

export const OPENED_KEY = "stock-vision:opened:v1";
export const OPENED_LIMIT = 1000;
export const MARKS_KEY = "stock-vision:journal-results:v1";
/** Replaced entries leave their results behind, so there is room for more than the journal holds. */
export const MARKS_LIMIT = JOURNAL_LIMIT * 2;
/** A leap year of days. */
const DAYS_KEPT = 366;

const TICKER = /^[A-Z][A-Z0-9.-]{0,9}$/;
const record = (value: unknown): [string, unknown][] =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? Object.entries(value) : [];

/** Each stock's days on which its page was opened, oldest first. */
export type Opened = Record<string, string[]>;

export function cleanOpened(value: unknown): Opened {
  return Object.fromEntries(record(value).flatMap(([symbol, days]) => {
    if (!TICKER.test(symbol) || !Array.isArray(days)) return [];
    const kept = [...new Set(days.filter(isDay))].sort().slice(-DAYS_KEPT);
    return kept.length ? [[symbol, kept]] : [];
  }).slice(0, OPENED_LIMIT));
}

/** One per stock and day; days too old to be reviewed are dropped. The same object when already counted. */
export function addOpened(opened: Opened, symbol: string, today: string): Opened {
  if (opened[symbol]?.includes(today)) return opened;
  const from = yearFrom(today);
  return cleanOpened(Object.fromEntries(Object.entries({ ...opened, [symbol]: [...opened[symbol] ?? [], today] })
    .map(([ticker, days]) => [ticker, days.filter((day) => day >= from)])));
}

/** A journal call's move since it was written, as last checked. */
export interface Mark {
  move: number;
  /** The session of the price it was checked with. */
  day: string;
}
/** Keyed by entry and starting price, so a replaced entry never borrows another's result. */
export type Marks = Record<string, Mark>;

export const markId = (entry: JournalEntry) => `${entryId(entry)}|${entry.price}`;

export function cleanMarks(value: unknown): Marks {
  return Object.fromEntries(record(value).flatMap(([id, mark]) => {
    const { move, day } = (mark ?? {}) as Record<string, unknown>;
    return typeof move === "number" && Number.isFinite(move) && isDay(day) ? [[id, { move, day }]] : [];
  }).slice(-MARKS_LIMIT));
}

/** Checks each call the shown prices and split list can answer. The same object when nothing changed. */
export function markCalls(
  marks: Marks, entries: readonly JournalEntry[], rows: readonly ScreenerRow[], splits: Splits | null | undefined,
  session: string | undefined, now: number,
): Marks {
  if (!splits || !session || splitsAreOld(splits, now)) return marks;
  const covered = splitsCoverFrom(splits);
  const bySymbol = new Map(rows.map((row) => [row.symbol, row]));
  let next = marks;
  for (const entry of entries) {
    const row = bySymbol.get(entry.symbol);
    // The saved price may be a few sessions older than the day, or the day ahead of New York's.
    const first = addDays(entry.day, -7);
    const last = addDays(entry.day, 1);
    if (entry.price === null || !row || row.price === null || row.older_bar || session < entry.day || covered > first) continue;
    if (splits.rows.some((split) => split.symbol === entry.symbol && split.ex_date >= first && split.ex_date <= last)) continue;
    const was = entry.price * splitFactor(splits, entry.symbol, entry.day, session);
    const move = Math.round((row.price / was - 1) * 10_000) / 10_000;
    const id = markId(entry);
    const old = next[id];
    if (old && (old.day > session || old.day === session && old.move === move)) continue;
    next = { ...next, [id]: { move, day: session } };
  }
  if (next !== marks && Object.keys(next).length > MARKS_LIMIT) {
    const live = new Set(entries.map(markId));
    next = Object.fromEntries(Object.entries(next).filter(([id]) => live.has(id)));
  }
  return next;
}

/** The first day of the reviewed year, which ends today. */
export const yearFrom = (today: string) => addDays(today, -364);
const within = (day: string, today: string) => day >= yearFrom(today) && day <= today;

export function mostOpened(opened: Opened, today: string, count = 10): { symbol: string; days: number }[] {
  return Object.entries(opened)
    .map(([symbol, days]) => ({ symbol, days: days.filter((day) => within(day, today)).length }))
    .filter(({ days }) => days > 0)
    .sort((a, b) => b.days - a.days || a.symbol.localeCompare(b.symbol))
    .slice(0, count);
}

/** A liked stock that rose, or a disliked one that fell, went the owner's way; a flat one neither. */
export function journalCalls(entries: readonly JournalEntry[], marks: Marks, today: string, count = 3) {
  const year = entries.filter((entry) => within(entry.day, today));
  const calls = year.flatMap((entry) => {
    const mark = marks[markId(entry)];
    return mark ? [{ entry, mark, gain: entry.liked ? mark.move : -mark.move }] : [];
  }).sort((a, b) => b.gain - a.gain || a.entry.symbol.localeCompare(b.entry.symbol));
  return {
    best: calls.filter(({ gain }) => gain > 0).slice(0, count),
    worst: calls.filter(({ gain }) => gain < 0).reverse().slice(0, count),
    total: year.length,
    unchecked: year.length - calls.length,
  };
}

/** The reviewed year's scored up-or-down picks. */
export function yearPicks(guesses: Guesses, today: string): Guesses {
  return Object.fromEntries(Object.entries(guesses)
    .filter(([id, { change }]) => change !== undefined && within(id.split(" ")[1], today)));
}

/** The biggest one-day moves the owner called right, and wrong. */
export function pickCalls(picks: Guesses, count = 3) {
  const moved = Object.entries(picks)
    .flatMap(([id, { up, change }]) => {
      const [symbol, date] = id.split(" ");
      return change ? [{ symbol, date, up, change }] : [];
    })
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || b.date.localeCompare(a.date) || a.symbol.localeCompare(b.symbol));
  return {
    best: moved.filter(({ up, change }) => change > 0 === up).slice(0, count),
    worst: moved.filter(({ up, change }) => change > 0 !== up).slice(0, count),
  };
}

/** The oldest thing kept from the reviewed year, which says how much of it is covered. */
export function firstRecord(opened: Opened, entries: readonly JournalEntry[], guesses: Guesses, today: string) {
  return [
    ...Object.values(opened).flat(),
    ...entries.map(({ day }) => day),
    ...Object.keys(guesses).map((id) => id.split(" ")[1]),
  ].filter((day) => within(day, today)).sort()[0];
}
