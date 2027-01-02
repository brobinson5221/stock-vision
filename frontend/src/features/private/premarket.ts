// The prices before the open stored by scripts/publish_premarket.py, ranked for the page.
import { easternDate, sessionOn } from "./market.ts";
import type { Splits } from "./splits.ts";

/** A 15-minute step, the feed's own 15 minutes and room to spare. */
const LAG = 35 * 60_000;
/** How many risers and fallers are shown. */
export const SHOWN = 10;

export interface Mover {
  symbol: string;
  price: number;
  /** Percent against the previous close. */
  change: number;
  /** When its one-minute bar started. */
  asOf: number;
}

export interface Premarket {
  day: string;
  fetchedAt: number;
  rows: Mover[];
}

const positive = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;

/** null for no stored row, undefined for anything unreadable. */
export function readPremarket(value: unknown): Premarket | null | undefined {
  if (value === null) return null;
  const { day, rows, fetched_at: fetched } = (typeof value === "object" ? value : {}) as Record<string, unknown>;
  const fetchedAt = typeof fetched === "string" ? Date.parse(fetched) : NaN;
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(fetchedAt) || !Array.isArray(rows)) {
    return undefined;
  }
  const movers = (rows as Record<string, unknown>[]).flatMap((row) => {
    const { symbol, price, previous, as_of: stamp } = row ?? {};
    const asOf = typeof stamp === "string" ? Date.parse(stamp) : NaN;
    return typeof symbol === "string" && positive(price) && positive(previous) && !Number.isNaN(asOf)
      && easternDate(asOf) === day
      ? [{ symbol, price, change: (price / previous - 1) * 100, asOf }] : [];
  });
  return movers.length ? { day, fetchedAt, rows: movers } : undefined;
}

/** What the page shows: today's prices only, without stocks that split today. */
export function premarketView(stored: Premarket, now: number, watched: ReadonlySet<string>, splits?: Splits["rows"]) {
  if (stored.day !== easternDate(now)) return null;
  const split = new Set(splits?.filter((row) => row.ex_date === stored.day).map((row) => row.symbol));
  // Judged by the shown figure, so a rounded zero is neither a riser nor a faller.
  const ranked = stored.rows.filter((row) => !split.has(row.symbol))
    .sort((a, b) => b.change - a.change || a.symbol.localeCompare(b.symbol));
  const session = sessionOn(stored.day);
  const open = session && session !== "unavailable" ? session.open : undefined;
  return {
    risers: ranked.filter((row) => Math.round(row.change * 100) > 0).slice(0, SHOWN),
    fallers: ranked.filter((row) => Math.round(row.change * 100) < 0).reverse().slice(0, SHOWN),
    mine: ranked.filter((row) => watched.has(row.symbol)),
    split: stored.rows.map((row) => row.symbol).filter((symbol) => split.has(symbol)).sort(),
    asOf: Math.max(...stored.rows.map((row) => row.asOf)),
    // Before the open a newer fetch was due; after it, the last one before the open was.
    old: open !== undefined && Math.min(now, open) - stored.fetchedAt > LAG,
    opened: open !== undefined && now >= open,
  };
}
