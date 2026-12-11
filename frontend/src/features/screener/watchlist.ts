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
