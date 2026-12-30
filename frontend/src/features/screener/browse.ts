// Filters, sorts, and pages rows in the browser.
// tests/fixtures/browse_cases.json is run against both, so keep them in step.
import type { RangeBound, RangeMetric, Stock, StockQuery } from "./api";

export class StockRangeError extends Error {}

/** A screener row; private rows may lack a price and carry their bar time. */
export interface ScreenerRow extends Omit<Stock, "price"> {
  price: number | null;
  bar_end?: string | null;
  older_bar?: boolean;
  /** Set only by the private page: the second price source differed at this session's latest check. */
  doubted?: boolean;
  /** Set only by the change screens. */
  baseline_price?: number | null;
  change_pct?: number | null;
  /** Set only by the private page: percent below the 52-week high, zero or negative. */
  from_high_pct?: number | null;
  /** Set only by the private page: percent below the highest daily close of the past 90 days. */
  from_peak_pct?: number | null;
  /** Set only by the private page, for a recent or announced stock split. */
  split_note?: string;
}

/** A stock that fails exactly one number filter, and only just. */
export interface NearMiss {
  symbol: string;
  name: string;
  metric: RangeMetric;
  edge: "min" | "max";
  value: number;
  bound: number;
}

// How far past a bound still counts as "only just", as a share of that bound.
const NEAR = 0.1;

export interface BrowseResult<Row extends ScreenerRow> {
  items: Row[];
  /** Closest first. Ignores paging and sort. */
  near: NearMiss[];
  total: number;
  sectors: string[];
}

type Metric = RangeMetric;
const metrics: readonly Metric[] = ["price", "market_cap", "pe_ratio", "dividend_yield"];
const nonNegative = new Set<Metric>(["price", "market_cap", "dividend_yield"]);
const decimal = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

const scales = { k: 1e3, m: 1e6, b: 1e9, t: 1e12 };

/** Turns a typed short amount such as 500B or $1.5T into plain digits; other text is left alone. */
export function expandAmount(text: string): string {
  const short = /^\$?(\d+\.?\d*|\.\d+)\s*([kmbt])$/i.exec(text.trim());
  if (!short) return text.trim();
  // 15 digits drops binary float noise (1.005B) without rounding away cents (0.07525K).
  return String(Number((Number(short[1]) * scales[short[2].toLowerCase() as keyof typeof scales]).toPrecision(15)));
}

export function parseBound(text: string | undefined, metric: Metric): number | null {
  const trimmed = metric === "market_cap" ? expandAmount(text ?? "") : text?.trim() ?? "";
  if (!trimmed) return null;
  const value = decimal.test(trimmed) ? Number(trimmed) : Number.NaN;
  if (!Number.isFinite(value) || (nonNegative.has(metric) && value < 0)) {
    throw new StockRangeError("Invalid financial range.");
  }
  return value;
}

function inRange(value: number | null, lower: number | null, upper: number | null) {
  if (lower === null && upper === null) return true;
  return value !== null && (lower === null || value >= lower) && (upper === null || value <= upper);
}

function compare(a: string | number, b: string | number) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function sectorOptions(rows: readonly ScreenerRow[]): string[] {
  const byCase = new Map<string, string>();
  for (const name of [...new Set(rows.map((row) => row.sector))].sort(compare)) {
    byCase.set(name.toLowerCase(), name);
  }
  return [...byCase.keys()].sort(compare).map((key) => byCase.get(key) as string);
}

export function browseRows<Row extends ScreenerRow>(rows: readonly Row[], query: StockQuery): BrowseResult<Row> {
  const bounds = Object.fromEntries(metrics.map((metric) => {
    const lower = parseBound(query.ranges[`min_${metric}` as RangeBound], metric);
    const upper = parseBound(query.ranges[`max_${metric}` as RangeBound], metric);
    if (lower !== null && upper !== null && lower > upper) throw new StockRangeError("Invalid financial range.");
    return [metric, [lower, upper]];
  })) as Record<Metric, [number | null, number | null]>;
  const search = query.q.trim().toLowerCase();
  const sector = query.sector.trim().toLowerCase();
  const named = rows.filter((row) =>
    (!sector || row.sector.toLowerCase() === sector) &&
    (row.symbol.toLowerCase().includes(search) || row.name.toLowerCase().includes(search)));
  const matches: Row[] = [];
  const near: NearMiss[] = [];
  for (const row of named) {
    const failed = metrics.filter((metric) => !inRange(row[metric] ?? null, ...bounds[metric]));
    if (failed.length === 0) matches.push(row);
    if (failed.length !== 1) continue;
    const metric = failed[0];
    const value = row[metric] ?? null;
    if (value === null) continue;
    const [lower, upper] = bounds[metric];
    const edge = lower !== null && value < lower ? "min" : "max";
    const bound = (edge === "min" ? lower : upper) as number;
    if (Math.abs(value - bound) <= Math.abs(bound) * NEAR) {
      near.push({ symbol: row.symbol, name: row.name, metric, edge, value, bound });
    }
  }
  // A zero bound has no near misses, so this never divides by zero.
  const gap = (miss: NearMiss) => Math.abs(miss.value - miss.bound) / Math.abs(miss.bound);
  near.sort((a, b) => gap(a) - gap(b) || compare(a.symbol, b.symbol));
  matches.sort((a, b) => compare(a.symbol, b.symbol));
  if (query.sortBy !== "symbol" || query.sortDir === "desc") {
    const direction = query.sortDir === "desc" ? -1 : 1;
    // Array sort is stable, so equal values keep ascending symbol order, as in Python.
    matches.sort((a, b) => {
      const left = a[query.sortBy] ?? null;
      const right = b[query.sortBy] ?? null;
      if (left === null || right === null) return left === right ? 0 : left === null ? 1 : -1;
      return direction * compare(left, right);
    });
  }
  return {
    items: matches.slice(query.offset, query.offset + query.limit),
    near,
    total: matches.length,
    sectors: sectorOptions(rows),
  };
}
