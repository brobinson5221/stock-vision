// The market as it stood at an earlier half hour of the shown session. No browser code, so node can test it.
import type { ScreenerRow } from "../screener/browse";
import type { PrivateSnapshot } from "./data";

const HALF_HOUR = 1_800_000;

/** The ends of the half hours that finished before the shown prices. Index is the candle view's slot. */
export function halfHours({ session_open, cutoff }: PrivateSnapshot): string[] {
  const open = Date.parse(session_open);
  const count = Math.max(0, Math.ceil((Date.parse(cutoff) - open) / HALF_HOUR) - 1);
  return Array.from({ length: count }, (_, slot) => new Date(open + (slot + 1) * HALF_HOUR).toISOString());
}

/** Null on anything unexpected, or prices from another session than the shown ones. */
export function readPrices(value: unknown, session: string): Map<string, number> | null {
  if (!Array.isArray(value)) return null;
  const prices = new Map<string, number>();
  for (const row of value as Record<string, unknown>[]) {
    if (row?.session_date !== session || typeof row.symbol !== "string" ||
      typeof row.close !== "number" || !(row.close > 0)) return null;
    prices.set(row.symbol, row.close);
  }
  return prices.size > 0 ? prices : null;
}

/** The rows with that time's prices; a stock with no price in the half hour has none. */
export function rowsAt(rows: readonly ScreenerRow[], prices: ReadonlyMap<string, number>): ScreenerRow[] {
  return rows.map((row) => ({ ...row, price: prices.get(row.symbol) ?? null, older_bar: false, bar_end: null }));
}
