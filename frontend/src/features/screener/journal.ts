// The decision journal: why the owner likes or dislikes a stock, asked about again 30 days later. Browser only.
import { localDay } from "./watchlist.ts";

export const JOURNAL_KEY = "stock-vision:journal:v1";
/** Small enough that a full journal still fits in a backup file. */
export const JOURNAL_LIMIT = 300;
export const JOURNAL_TEXT_LIMIT = 500;
export const ASK_AFTER_DAYS = 30;

export interface JournalEntry {
  symbol: string;
  /** The day it was written, YYYY-MM-DD on the viewer's own calendar. */
  day: string;
  liked: boolean;
  why: string;
  /** The price on screen when it was written. */
  price: number | null;
  answer?: string;
  answered?: string;
}

export const entryId = ({ symbol, day }: JournalEntry) => `${symbol}|${day}`;

/** A day on the calendar: showing one that is not, such as month 13, would crash the page. */
export function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

// Trimmed again after the cut, so cleaning twice gives the same text and a restore sees no difference.
const text = (value: unknown) =>
  (typeof value === "string" ? value.trim().slice(0, JOURNAL_TEXT_LIMIT).trimEnd() : "");

/** Keeps only whole entries, one per stock and day, up to the limit. */
export function cleanJournal(value: unknown): JournalEntry[] {
  if (!Array.isArray(value)) return [];
  const entries = new Map<string, JournalEntry>();
  for (const item of value) {
    if (entries.size === JOURNAL_LIMIT) break;
    const { symbol, day, liked, why, price, answer, answered } = (item ?? {}) as Record<string, unknown>;
    if (typeof symbol !== "string" || !/^[A-Z][A-Z0-9.-]*$/.test(symbol)) continue;
    if (!isDay(day) || typeof liked !== "boolean" || !text(why)) continue;
    const entry: JournalEntry = {
      symbol, day, liked, why: text(why),
      price: typeof price === "number" && price > 0 && Number.isFinite(price) ? price : null,
      ...(text(answer) && isDay(answered) ? { answer: text(answer), answered } : {}),
    };
    if (!entries.has(entryId(entry))) entries.set(entryId(entry), entry);
  }
  return [...entries.values()];
}

/** The day the journal asks about an entry. */
export function askDay(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  return localDay(new Date(year, month - 1, date + ASK_AFTER_DAYS));
}

/** A restored answer belongs to a saved entry that has none and is otherwise the same. */
export function withAnswer(mine: JournalEntry, theirs: JournalEntry): JournalEntry | undefined {
  const same = mine.liked === theirs.liked && mine.why === theirs.why && mine.price === theirs.price;
  return !mine.answered && theirs.answered && same ? theirs : undefined;
}

export const isAsking = (entry: JournalEntry, today: string) => !entry.answered && askDay(entry.day) <= today;

/** Whether a new entry fits; a second one for a stock on the same day replaces the first. */
export const hasRoom = (entries: readonly JournalEntry[], symbol: string, day: string) =>
  entries.length < JOURNAL_LIMIT || entries.some((entry) => entryId(entry) === `${symbol}|${day}`);

export function addEntry(entries: readonly JournalEntry[], entry: JournalEntry): JournalEntry[] {
  if (!hasRoom(entries, entry.symbol, entry.day)) return [...entries];
  return cleanJournal([...entries.filter((other) => entryId(other) !== entryId(entry)), entry]);
}

export function answerEntry(entries: readonly JournalEntry[], id: string, answer: string, today: string) {
  return cleanJournal(entries.map((entry) => (entryId(entry) === id && !entry.answered ? { ...entry, answer, answered: today } : entry)));
}
