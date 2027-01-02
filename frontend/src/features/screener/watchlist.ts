// A watchlist: tickers kept in this browser's local storage, sent only for the morning email
// when the owner switches that on.
export const WATCHLIST_KEY = "stock-vision:watchlist:v1";
export const WATCHLIST_LIMIT = 200;

/** The browser's local storage, or undefined when policy blocks even looking at it. */
export function browserStorage(scope: { localStorage: Storage } = window): Storage | undefined {
  try {
    return scope.localStorage;
  } catch {
    return undefined;
  }
}

const SYMBOL = /^[A-Z][A-Z0-9.-]*$/;

/** Keeps only valid, unique tickers in first-seen order, up to the limit. */
export function cleanWatchlist(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item === "string" && SYMBOL.test(item)) seen.add(item);
    if (seen.size === WATCHLIST_LIMIT) break;
  }
  return [...seen];
}

/** Reads the saved list; damaged or unavailable storage gives an empty list. */
export function readWatchlist(storage: Pick<Storage, "getItem"> | undefined): string[] {
  try {
    const text = storage?.getItem(WATCHLIST_KEY);
    return text ? cleanWatchlist(JSON.parse(text)) : [];
  } catch {
    return [];
  }
}

/** Saves the list and reports whether the browser accepted it. */
export function saveWatchlist(storage: Pick<Storage, "setItem"> | undefined, symbols: readonly string[]): boolean {
  try {
    if (!storage) return false;
    storage.setItem(WATCHLIST_KEY, JSON.stringify(cleanWatchlist(symbols)));
    return true;
  } catch {
    return false;
  }
}

export function addToWatchlist(symbols: readonly string[], symbol: string): string[] {
  return cleanWatchlist([...symbols, symbol]);
}

/** Splits pasted text on commas, spaces and new lines, and sorts each ticker by what happens to it. */
export function pasteTickers(symbols: readonly string[], text: string, known: readonly string[]) {
  const listed = new Set(known);
  // Other sites write share classes as BRK-B or BRK/B.
  const dotted = (symbol: string) => {
    const dot = symbol.replace(/[-/]/, ".");
    return !listed.has(symbol) && listed.has(dot) ? dot : symbol;
  };
  const pasted = [...new Set(text.toUpperCase().split(/[\s,;]+/).filter(Boolean).map(dotted))];
  const watched = new Set(symbols);
  const already = pasted.filter((symbol) => watched.has(symbol));
  const found = pasted.filter((symbol) => !watched.has(symbol) && listed.has(symbol) && SYMBOL.test(symbol));
  const notFound = pasted.filter((symbol) => !watched.has(symbol) && !found.includes(symbol));
  const added = found.slice(0, Math.max(0, WATCHLIST_LIMIT - symbols.length));
  return { next: [...symbols, ...added], added, already, notFound, noRoom: found.slice(added.length) };
}

export function removeFromWatchlist(symbols: readonly string[], symbol: string): string[] {
  return symbols.filter((item) => item !== symbol);
}

// Stocks the owner never wants to see in a list, as cleanWatchlist keeps them. Browser only.
export const HIDDEN_KEY = "stock-vision:hidden:v1";

// Watchlist groups: at most one short name per watched ticker, saved apart from the watchlist.
export const GROUPS_KEY = "stock-vision:watchlist-groups:v1";
export const GROUP_NAME_LIMIT = 30;

export type Groups = Record<string, string>;

/** A list collapses spaces, so names are kept that way and two never look alike. */
export const tidyGroupName = (name: string) => name.replace(/\s+/g, " ").trim();

function cleanTexts(value: unknown, limit: number): Groups {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value)
    .flatMap(([symbol, name]) => {
      const short = typeof name === "string" ? tidyGroupName(name).slice(0, limit).trim() : "";
      return SYMBOL.test(symbol) && short ? [[symbol, short] as const] : [];
    })
    .slice(0, WATCHLIST_LIMIT));
}

/** Keeps only valid tickers with a non-empty name, up to the watchlist limit. */
export const cleanGroups = (value: unknown) => cleanTexts(value, GROUP_NAME_LIMIT);

// Watchlist notes: one short line per watched ticker, saved like the groups.
export const NOTES_KEY = "stock-vision:watchlist-notes:v1";
export const NOTE_LIMIT = 100;
export const cleanNotes = (value: unknown) => cleanTexts(value, NOTE_LIMIT);

/** An empty name takes the ticker out of its group. */
export function setGroup(groups: Groups, symbol: string, name: string): Groups {
  const rest = Object.fromEntries(Object.entries(groups).filter(([key]) => key !== symbol));
  return cleanGroups({ ...rest, [symbol]: name });
}

/** The names in use by these tickers, sorted. */
export function groupNames(groups: Groups, symbols: readonly string[]): string[] {
  return [...new Set(symbols.flatMap((symbol) => groups[symbol] ?? []))].sort((a, b) => a.localeCompare(b));
}

/** An empty note removes it. */
export function setNote(notes: Groups, symbol: string, note: string): Groups {
  const rest = Object.fromEntries(Object.entries(notes).filter(([key]) => key !== symbol));
  return cleanNotes({ ...rest, [symbol]: note });
}

// The day each watchlist note was last written, for the stock page's chart. The words are kept
// beside the day, so a day left over from another note never dates this one.
export const NOTE_DAYS_KEY = "stock-vision:watchlist-note-days:v1";
export type NoteDays = Record<string, { day: string; note: string }>;

/** Keeps only valid tickers with a real day and a note, up to the watchlist limit. */
export function cleanNoteDays(value: unknown): NoteDays {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).flatMap(([symbol, entry]) => {
    const { day, note } = (entry ?? {}) as Partial<NoteDays[string]>;
    const words = cleanNotes({ [symbol]: note })[symbol];
    // A day the calendar lacks would crash the date formatting.
    return words && typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day))
      ? [[symbol, { day, note: words }] as const] : [];
  }).slice(0, WATCHLIST_LIMIT));
}

/** An empty note removes it. */
export function setNoteDay(days: NoteDays, symbol: string, day: string, note: string): NoteDays {
  const rest = Object.fromEntries(Object.entries(days).filter(([key]) => key !== symbol));
  return cleanNoteDays({ ...rest, [symbol]: { day, note } });
}

// The price each watched stock would be acted at. Browser only.
export const TARGETS_KEY = "stock-vision:watchlist-targets:v1";
export const TARGET_TOP = 1_000_000_000;
export type Targets = Record<string, number>;

const isTarget = (value: unknown): value is number => typeof value === "number" && value > 0 && value < TARGET_TOP;

/** Keeps only valid tickers with a positive price, up to the watchlist limit. */
export function cleanTargets(value: unknown): Targets {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value)
    .filter((entry): entry is [string, number] => SYMBOL.test(entry[0]) && isTarget(entry[1]))
    .slice(0, WATCHLIST_LIMIT));
}

/** `undefined` removes it. */
export function setTarget(targets: Targets, symbol: string, target: number | undefined): Targets {
  const rest = Object.fromEntries(Object.entries(targets).filter(([key]) => key !== symbol));
  return cleanTargets({ ...rest, [symbol]: target });
}

/** An empty box is `undefined` (no target); anything that is not a positive price is null. */
export function parseTarget(text: string): number | null | undefined {
  // Only thousands commas, so "90,5" is refused rather than read as 905.
  const plain = text.replace(/[$\s]|,(?=\d{3}(\D|$))/g, "");
  if (!plain) return undefined;
  const value = Number(plain);
  return isTarget(value) ? value : null;
}

/** How far the price is from the target, as a share of the target, to two places. */
export function targetDistance(price: number, target: number): string {
  const percent = ((price - target) / target * 100).toFixed(2);
  if (Number(percent) === 0) return "At target";
  return `${Math.abs(Number(percent)).toFixed(2)}% ${Number(percent) > 0 ? "above" : "below"} target`;
}

// The day to look at a watched stock again, as YYYY-MM-DD on the viewer's own calendar.
export const DATES_KEY = "stock-vision:watchlist-dates:v1";

export const cleanDates = (value: unknown): Groups => Object.fromEntries(
  Object.entries(cleanTexts(value, 20)).filter(([, day]) => /^\d{4}-\d{2}-\d{2}$/.test(day)));

/** An empty date removes it. */
export function setDate(dates: Groups, symbol: string, day: string): Groups {
  const rest = Object.fromEntries(Object.entries(dates).filter(([key]) => key !== symbol));
  return cleanDates({ ...rest, [symbol]: day });
}

export function localDay(date = new Date()): string {
  const two = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** A day that passed while the page was closed stays due until it is changed. */
export const isDue = (day: string | undefined, today: string) => day !== undefined && day <= today;

// Stocks taken off the watchlist, with the price on screen at the time. Browser only.
export const DROPPED_KEY = "stock-vision:watchlist-dropped:v1";
/** `price` is null when the page had none. */
export type Dropped = Record<string, { day: string; price: number | null }>;

/** Keeps only valid entries, oldest first, the latest removals up to the watchlist limit. */
export function cleanDropped(value: unknown): Dropped {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).flatMap(([symbol, entry]) => {
    const { day, price } = (entry ?? {}) as Partial<Dropped[string]>;
    return SYMBOL.test(symbol) && typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) &&
      // A day the calendar lacks would crash the date formatting.
      !Number.isNaN(Date.parse(day)) && (price === null || isTarget(price))
      ? [[symbol, { day, price }] as const] : [];
  }).sort(([, a], [, b]) => a.day.localeCompare(b.day)).slice(-WATCHLIST_LIMIT));
}

/** A second removal replaces the first and counts as the latest. */
export function addDropped(dropped: Dropped, symbol: string, day: string, price: number | null): Dropped {
  const rest = Object.fromEntries(Object.entries(dropped).filter(([key]) => key !== symbol));
  return cleanDropped({ ...rest, [symbol]: { day, price } });
}

// The same research questions for each stock, watched or not. Browser only.
export const RESEARCH_KEY = "stock-vision:research:v1";
export const RESEARCH_QUESTIONS = [
  ["business", "What does the company do, and how does it make money?"],
  ["why", "Why are you looking at it now?"],
  ["risk", "What could go wrong?"],
  ["change", "What would change your mind?"],
] as const;
export const ANSWER_LIMIT = 300;
export const RESEARCH_LIMIT = 800;
/** Answers keyed "TICKER|question". */
export type Research = Record<string, string>;

/** Keeps only non-blank answers to known questions, up to the limit. Text is not trimmed: it is saved while typing. */
export function cleanResearch(value: unknown): Research {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).flatMap(([key, answer]) => {
    const [symbol, question, extra] = key.split("|");
    const known = SYMBOL.test(symbol) && extra === undefined && RESEARCH_QUESTIONS.some(([id]) => id === question);
    return known && typeof answer === "string" && answer.trim() ? [[key, answer.slice(0, ANSWER_LIMIT)]] : [];
  }).slice(0, RESEARCH_LIMIT));
}
