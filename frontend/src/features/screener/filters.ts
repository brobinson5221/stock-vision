// Named searches, filters, and sorts. Only type imports, so node can test it.
import type { RangeBound, StockQuery, StockSort } from "./api";

export const FILTERS_KEY = "stock-vision:filters:v1";
export const FILTER_LIMIT = 20;

export type SavedFilter = Pick<StockQuery, "q" | "sector" | "ranges" | "sortBy" | "sortDir"> & { name: string };

const sortKeys: readonly string[] =
  ["symbol", "name", "sector", "price", "market_cap", "pe_ratio", "dividend_yield", "eps",
    "revenue_growth", "net_margin", "debt_to_equity", "price_to_sales", "price_to_book", "return_on_equity",
    "quick_ratio", "payout_ratio", "dividend_growth", "change_pct", "baseline_price", "from_high_pct",
    "from_peak_pct"];
const bounds: readonly RangeBound[] =
  ["min_price", "max_price", "min_market_cap", "max_market_cap", "min_pe_ratio", "max_pe_ratio",
    "min_dividend_yield", "max_dividend_yield"];

/** Drops damaged entries and anything the API would refuse as a sort. */
export function cleanFilters(value: unknown): SavedFilter[] {
  if (!Array.isArray(value)) return [];
  const text = (field: unknown) => (typeof field === "string" ? field : "");
  const byName = new Map<string, SavedFilter>();
  for (const entry of value) {
    const name = text(entry?.name).trim();
    if (!name) continue;
    byName.set(name, {
      name,
      q: text(entry.q).slice(0, 100),
      sector: text(entry.sector),
      ranges: Object.fromEntries(bounds.flatMap((bound) => {
        const saved = text(entry.ranges?.[bound]);
        return saved ? [[bound, saved]] : [];
      })),
      sortBy: (sortKeys.includes(entry.sortBy) ? entry.sortBy : "symbol") as StockSort["sortBy"],
      sortDir: entry.sortDir === "desc" ? "desc" : "asc",
    });
  }
  return [...byName.values()].slice(0, FILTER_LIMIT);
}

/** The same name replaces; a new one past the limit is not added. */
export function saveFilter(list: readonly SavedFilter[], entry: SavedFilter): SavedFilter[] {
  if (list.some(({ name }) => name === entry.name)) {
    return list.map((saved) => (saved.name === entry.name ? entry : saved));
  }
  return list.length >= FILTER_LIMIT ? [...list] : [...list, entry];
}

/**
 * The query after applying a saved filter, by the same rules as switching views: a change screen
 * drops the market cap and P/E ranges, and a sort the screen has no column for falls back.
 */
export function applyFilter(query: StockQuery, saved: SavedFilter, screen: {
  columns: readonly { key: string }[];
  changeScreen: boolean;
  fallback?: StockSort;
}): StockQuery {
  const { q, sector, ranges, sortBy, sortDir } = saved;
  const shown = screen.columns.some(({ key }) => key === sortBy);
  return {
    ...query,
    q,
    sector,
    ranges: screen.changeScreen
      ? Object.fromEntries(Object.entries(ranges).filter(([bound]) => bound.endsWith("_price")))
      : ranges,
    ...(shown ? { sortBy, sortDir } : screen.fallback ?? { sortBy: "symbol", sortDir: "asc" }),
    offset: 0,
  };
}
