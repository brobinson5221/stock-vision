// Which stocks matched each saved filter at the last visit, for "New on your screens". Browser only.
import { browseRows, type ScreenerRow } from "./browse.ts";
import { FILTER_LIMIT, type SavedFilter } from "./filters.ts";

/** The latest matches, which the backup carries. */
export const SCREENS_KEY = "stock-vision:screen-matches:v1";
/** When the page was last seen, and the matches of the visit before. */
export const SCREENS_BASE_KEY = "stock-vision:screen-visit:v1";
// The same rule as "Since last visit": half an hour away starts a new visit.
const VISIT_GAP = 30 * 60_000;

/** One filter's matches. `rule` is the filter's own settings, so an edited one starts over. */
export interface ScreenSeen { rule: string; symbols: string[] }
export type Seen = Record<string, ScreenSeen>;
export interface ScreenVisit { seenAt: number; base: Seen }

const ruleOf = (filter: SavedFilter) =>
  JSON.stringify({ ...filter, name: undefined, sortBy: undefined, sortDir: undefined });

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function cleanSeen(value: unknown): Seen {
  if (!record(value)) return {};
  return Object.fromEntries(Object.entries(value).flatMap(([name, entry]) => {
    const { rule, symbols } = (entry ?? {}) as Partial<ScreenSeen>;
    return typeof rule === "string" && Array.isArray(symbols) && symbols.every((item) => typeof item === "string")
      ? [[name, { rule, symbols }] as const] : [];
  }).slice(0, FILTER_LIMIT));
}

export function cleanScreenVisit(value: unknown): ScreenVisit {
  const { seenAt, base } = (record(value) ? value : {}) as Partial<ScreenVisit>;
  return { seenAt: typeof seenAt === "number" ? seenAt : 0, base: cleanSeen(base) };
}

/**
 * What each filter matches now. A filter is left as it was when a figure it needs has not loaded,
 * and a stock with no price this sweep stays where it was: neither is joining or leaving.
 */
export function screenMatches(
  rows: readonly ScreenerRow[], filters: readonly SavedFilter[], previous: Seen, figuresLoaded: boolean,
): Seen {
  const unpriced = new Set(rows.flatMap((row) => (row.price === null ? [row.symbol] : [])));
  return Object.fromEntries(filters.flatMap((filter) => {
    const rule = ruleOf(filter);
    const before = previous[filter.name]?.rule === rule ? previous[filter.name] : undefined;
    const kept = before ? [[filter.name, before] as const] : [];
    const needsFigures = Object.entries(filter.ranges).some(([bound, value]) => !bound.endsWith("_price") && value?.trim());
    if (needsFigures && !figuresLoaded) return kept;
    try {
      const matched = browseRows(rows, { ...filter, offset: 0, limit: rows.length }).items.map((row) => row.symbol);
      const held = before?.symbols.filter((symbol) => unpriced.has(symbol) && !matched.includes(symbol)) ?? [];
      return [[filter.name, { rule, symbols: [...matched, ...held] }] as const];
    } catch {
      return kept; // A range the filters refuse.
    }
  }));
}

/**
 * The visit and its matches after a load. Half an hour away makes the last matches the ones to
 * compare with. No rows means nothing was learned, so nothing is forgotten.
 */
export function nextScreenVisit(
  visit: ScreenVisit, latest: Seen, rows: readonly ScreenerRow[], filters: readonly SavedFilter[],
  figuresLoaded: boolean, now: number,
): { visit: ScreenVisit; latest: Seen } {
  if (rows.length === 0) return { visit, latest };
  const base = now - visit.seenAt > VISIT_GAP ? latest : visit.base;
  return { visit: { seenAt: now, base }, latest: screenMatches(rows, filters, latest, figuresLoaded) };
}

/** Each stock that joined a filter since the last visit, with the filters' names. */
export function newOnScreens(base: Seen, latest: Seen, filters: readonly SavedFilter[]): Map<string, string[]> {
  const joined = new Map<string, string[]>();
  for (const filter of filters) {
    const now = latest[filter.name];
    const then = base[filter.name];
    if (!now || !then || now.rule !== ruleOf(filter) || then.rule !== now.rule) continue;
    const had = new Set(then.symbols);
    for (const symbol of now.symbols) {
      if (!had.has(symbol)) joined.set(symbol, [...(joined.get(symbol) ?? []), filter.name]);
    }
  }
  return joined;
}
