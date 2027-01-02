// Validates the owner-only Supabase views and turns them into screener rows.
import type { ScreenerRow } from "../screener/browse";
import { OLDER_BAR, type CollectorDay, type Snapshot } from "./market.ts";

export interface PrivateSnapshot extends Snapshot {
  session_open: string;
  session_close: string;
  symbol_count: number;
  fresh: number;
  missing: number;
  rows: { symbol: string; close: number | null; bar_end: string | null }[];
}

export interface ReferenceRow {
  symbol: string;
  name: string;
  sector: string;
}

export interface Fundamentals {
  rows: Map<string, Record<"market_cap" | "pe_ratio" | "eps" | "dividend_yield" | "week52_high" | "week52_low" |
    "revenue_growth" | "net_margin" | "debt_to_equity", number | null>>;
  fetched_at: string | null;
}

export interface PrivateData {
  snapshot: PrivateSnapshot | null;
  rows: ScreenerRow[];
  days: CollectorDay[];
  referenceCount: number;
  /** Null when the view could not be read; prices still show. */
  fundamentals: Fundamentals | null;
}

export class InvalidPrivateData extends Error {}

const SYMBOL = /^[A-Z][A-Z0-9.-]*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_STATUSES = new Set(["collecting", "start_window_missed", "universe_invalid"]);
export const UNCLASSIFIED = "Unclassified";

/**
 * The S&P 500 rows. Extra stocks the collector adds have no name and sector row, so they stay out of
 * index-wide figures. With no sectors loaded at all, every row counts.
 */
export function indexRows(rows: readonly ScreenerRow[]): readonly ScreenerRow[] {
  const listed = rows.filter((row) => row.sector !== UNCLASSIFIED);
  return listed.length ? listed : rows;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function time(value: unknown): number {
  const parsed = typeof value === "string" ? Date.parse(value) : Number.NaN;
  if (!Number.isFinite(parsed)) throw new InvalidPrivateData("Invalid timestamp.");
  return parsed;
}

function count(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new InvalidPrivateData("Invalid count.");
  }
  return value;
}

function checkSnapshot(value: unknown): PrivateSnapshot {
  if (!isRecord(value) || typeof value.session_date !== "string" || !DATE.test(value.session_date) ||
    !Array.isArray(value.rows)) throw new InvalidPrivateData("Invalid snapshot.");
  const open = time(value.session_open);
  const close = time(value.session_close);
  const cutoff = time(value.cutoff);
  time(value.published_at);
  const symbols = count(value.symbol_count);
  count(value.fresh);
  count(value.missing);
  if (!(open < cutoff && cutoff <= close) || value.rows.length !== symbols) {
    throw new InvalidPrivateData("Invalid snapshot window.");
  }
  const seen = new Set<string>();
  for (const row of value.rows as unknown[]) {
    if (!isRecord(row) || typeof row.symbol !== "string" || !SYMBOL.test(row.symbol) || seen.has(row.symbol)) {
      throw new InvalidPrivateData("Invalid snapshot row.");
    }
    seen.add(row.symbol);
    if (row.close === null && row.bar_end === null) continue;
    const end = time(row.bar_end);
    if (typeof row.close !== "number" || !Number.isFinite(row.close) || row.close <= 0 || end <= open || end > cutoff) {
      throw new InvalidPrivateData("Invalid snapshot row.");
    }
  }
  return value as unknown as PrivateSnapshot;
}

export function checkReference(values: unknown): ReferenceRow[] {
  if (!Array.isArray(values)) throw new InvalidPrivateData("Invalid reference list.");
  return values.map((value: unknown) => {
    if (!isRecord(value) || typeof value.symbol !== "string" || !SYMBOL.test(value.symbol) ||
      typeof value.name !== "string" || !value.name.trim() ||
      typeof value.sector !== "string" || !value.sector.trim()) throw new InvalidPrivateData("Invalid reference row.");
    return { symbol: value.symbol, name: value.name.trim(), sector: value.sector.trim() };
  });
}

function checkDays(values: unknown): CollectorDay[] {
  if (!Array.isArray(values)) throw new InvalidPrivateData("Invalid collector days.");
  return values.map((value: unknown) => {
    if (!isRecord(value) || typeof value.session_date !== "string" || !DATE.test(value.session_date) ||
      typeof value.status !== "string" || !DAY_STATUSES.has(value.status)) {
      throw new InvalidPrivateData("Invalid collector day.");
    }
    return { session_date: value.session_date, status: value.status as CollectorDay["status"] };
  });
}

// Fundamentals are optional: anything unexpected hides them instead of hiding prices.
export function readFundamentals(values: unknown): Fundamentals | null {
  if (!Array.isArray(values)) return null;
  const optional = (value: unknown) => value === null || (typeof value === "number" && Number.isFinite(value));
  const rows: Fundamentals["rows"] = new Map();
  let oldest: string | null = null;
  for (const value of values as unknown[]) {
    if (!isRecord(value) || typeof value.symbol !== "string" || !optional(value.market_cap) ||
      !optional(value.pe_ratio) || !optional(value.eps ?? null) || !optional(value.dividend_yield ?? null) ||
      !optional(value.week52_high ?? null) || !optional(value.week52_low ?? null) ||
      !optional(value.revenue_growth ?? null) || !optional(value.net_margin ?? null) ||
      !optional(value.debt_to_equity ?? null) || typeof value.fetched_at !== "string" ||
      !Number.isFinite(Date.parse(value.fetched_at))) return null;
    rows.set(value.symbol, {
      market_cap: value.market_cap as number | null,
      pe_ratio: value.pe_ratio as number | null,
      eps: (value.eps ?? null) as number | null,
      dividend_yield: (value.dividend_yield ?? null) as number | null,
      week52_high: (value.week52_high ?? null) as number | null,
      week52_low: (value.week52_low ?? null) as number | null,
      revenue_growth: (value.revenue_growth ?? null) as number | null,
      net_margin: (value.net_margin ?? null) as number | null,
      debt_to_equity: (value.debt_to_equity ?? null) as number | null,
    });
    if (oldest === null || Date.parse(value.fetched_at) < Date.parse(oldest)) oldest = value.fetched_at;
  }
  return { rows, fetched_at: oldest };
}

/** Percent below the 52-week high. The high is fetched daily, so a price above it is a new high: 0. */
function fromHigh(price: number | null, high: number | null | undefined) {
  return price !== null && high != null && high > 0 ? Math.min(0, (price / high - 1) * 100) : null;
}

/** Fills market cap, P/E, dividend yield and the distance from the 52-week high into already loaded data. */
export function withFundamentals(data: PrivateData, values: unknown): PrivateData {
  const fundamentals = readFundamentals(values);
  const rows = data.rows.map((row) => ({
    ...row,
    market_cap: fundamentals?.rows.get(row.symbol)?.market_cap ?? null,
    pe_ratio: fundamentals?.rows.get(row.symbol)?.pe_ratio ?? null,
    eps: fundamentals?.rows.get(row.symbol)?.eps ?? null,
    dividend_yield: fundamentals?.rows.get(row.symbol)?.dividend_yield ?? null,
    revenue_growth: fundamentals?.rows.get(row.symbol)?.revenue_growth ?? null,
    net_margin: fundamentals?.rows.get(row.symbol)?.net_margin ?? null,
    debt_to_equity: fundamentals?.rows.get(row.symbol)?.debt_to_equity ?? null,
    from_high_pct: fromHigh(row.price, fundamentals?.rows.get(row.symbol)?.week52_high),
  }));
  return { ...data, rows, fundamentals };
}

/** Marks the stocks doubted in the shown session; anything unexpected marks none. */
export function withDoubts(data: PrivateData, values: unknown): PrivateData {
  const { snapshot } = data;
  if (!snapshot || !Array.isArray(values)) return data;
  const open = Date.parse(snapshot.session_open);
  const cutoff = Date.parse(snapshot.cutoff);
  const doubted = new Set(values.flatMap((value: unknown) => {
    if (!isRecord(value) || typeof value.symbol !== "string" || typeof value.bar_start !== "string") return [];
    const at = Date.parse(value.bar_start);
    return at >= open && at < cutoff ? [value.symbol] : [];
  }));
  if (doubted.size === 0) return data;
  return { ...data, rows: data.rows.map((row) => (doubted.has(row.symbol) ? { ...row, doubted: true } : row)) };
}

/** Checks the views' results and joins prices with names, sectors and fundamentals. */
export function buildPrivateData(
  snapshotValue: unknown, referenceValue: unknown, daysValue: unknown, fundamentalsValue: unknown = [],
): PrivateData {
  const snapshot = snapshotValue === null ? null : checkSnapshot(snapshotValue);
  const reference = new Map(checkReference(referenceValue).map((row) => [row.symbol, row]));
  const days = checkDays(daysValue);
  const cutoff = snapshot ? Date.parse(snapshot.cutoff) : 0;
  const rows = (snapshot?.rows ?? []).map(({ symbol, close, bar_end }): ScreenerRow => {
    const known = reference.get(symbol);
    return {
      symbol,
      name: known?.name ?? symbol,
      sector: known?.sector ?? UNCLASSIFIED,
      price: close,
      market_cap: null,
      pe_ratio: null,
      bar_end,
      older_bar: bar_end !== null && Date.parse(bar_end) < cutoff - OLDER_BAR,
    };
  });
  return withFundamentals({ snapshot, rows, days, referenceCount: reference.size, fundamentals: null }, fundamentalsValue);
}
