// What a saved filter means to the collector: its search, sector and ranges as plain values.
// Sort is left out. tests/fixtures/filter_alert_cases.json is run here and against the database.
import { browseRows, parseBound } from "../screener/browse.ts";
import type { SavedFilter } from "../screener/filters.ts";
import type { RangeBound, RangeMetric } from "../screener/api.ts";

const METRICS: readonly RangeMetric[] = ["price", "market_cap", "pe_ratio", "dividend_yield"];
export const BOUNDS = METRICS.flatMap((metric) => [`min_${metric}`, `max_${metric}`] as RangeBound[]);

export type Criteria = { q: string; sector: string } & Record<RangeBound, number | null>;

/** Null when the page itself would refuse one of the ranges. */
export function alertCriteria({ q, sector, ranges }: Pick<SavedFilter, "q" | "sector" | "ranges">): Criteria | null {
  try {
    browseRows([], { q, sector, ranges, sortBy: "symbol", sortDir: "asc", offset: 0, limit: 1 });
    return {
      q: q.trim().toLowerCase(),
      sector: sector.trim().toLowerCase(),
      ...Object.fromEntries(BOUNDS.map((bound) =>
        [bound, parseBound(ranges[bound], bound.slice(4) as RangeMetric)])) as Record<RangeBound, number | null>,
    };
  } catch {
    return null;
  }
}

export const sameCriteria = (a: Criteria, b: Criteria) =>
  a.q === b.q && a.sector === b.sector && BOUNDS.every((bound) => a[bound] === b[bound]);
