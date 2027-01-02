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
  /** Past-year sales against the year before, in percent. Only the private page loads it. */
  revenue_growth?: number | null;
  /** Past-year profit as a percent of sales. Only the private page loads it. */
  net_margin?: number | null;
  /** Debt divided by shareholders' equity. Only the private page loads it. */
  debt_to_equity?: number | null;
  /** Value, quality and dividend figures, like the three above: only the private page loads them. */
  price_to_sales?: number | null;
  price_to_book?: number | null;
  return_on_equity?: number | null;
  quick_ratio?: number | null;
  payout_ratio?: number | null;
  dividend_growth?: number | null;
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
  sortBy: keyof Stock | "baseline_price" | "change_pct" | "from_high_pct" | "from_peak_pct";
  sortDir: "asc" | "desc";
}

export interface StockQuery extends StockSort {
  limit: number;
  offset: number;
  q: string;
  sector: string;
  ranges: Partial<Record<RangeBound, string>>;
}
