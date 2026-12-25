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
