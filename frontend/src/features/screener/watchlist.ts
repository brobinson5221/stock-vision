// A watchlist: tickers kept in this browser's local storage, never sent anywhere.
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

export function removeFromWatchlist(symbols: readonly string[], symbol: string): string[] {
  return symbols.filter((item) => item !== symbol);
}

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
