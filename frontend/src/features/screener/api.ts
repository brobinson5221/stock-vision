import { StockRangeError } from "./browse";

export { StockRangeError };

export interface Stock {
  symbol: string;
  name: string;
  sector: string;
  price: number;
  market_cap: number | null;
  pe_ratio: number | null;
  /** Percent of the price paid out in a year; only the private page fills it. */
  dividend_yield?: number | null;
  /** Profit per share over the past year, negative for a loss. Only the private page loads it. */
  eps?: number | null;
}

export interface StockPage {
  items: Stock[];
  total: number;
  limit: number;
  offset: number;
  provenance: string;
  source_name: string | null;
  as_of: string | null;
  stale?: boolean | null;
  sectors: string[];
  currency: "USD";
}

export type RangeMetric = "price" | "market_cap" | "pe_ratio" | "dividend_yield";
export type RangeBound = `${"min" | "max"}_${RangeMetric}`;

export interface StockSort {
  sortBy: keyof Stock | "baseline_price" | "change_pct" | "from_high_pct";
  sortDir: "asc" | "desc";
}

export interface StockQuery extends StockSort {
  limit: number;
  offset: number;
  q: string;
  sector: string;
  ranges: Partial<Record<RangeBound, string>>;
}
