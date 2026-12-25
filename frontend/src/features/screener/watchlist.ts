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

// The price each watched stock would be acted at. Browser only, unlike price alerts.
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
