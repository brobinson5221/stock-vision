// What the optional private_insiders view holds for one stock: insiders' open-market buys and sales.

export interface InsiderTrade { name: string; kind: "buy" | "sale"; date: string; filed: string; shares: number; price: number }
export interface InsiderTotals { buys: number; bought: number; sales: number; sold: number }
/** `fetched` is undefined when nothing has been stored for the stock. */
export type Insiders =
  | { fetched?: undefined; trades?: undefined; totals?: undefined }
  | { fetched: number; trades: InsiderTrade[]; totals: InsiderTotals };

const isDay = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;

function readTrade(item: unknown): InsiderTrade[] {
  const { name, kind, date, filed, shares, price } = (item ?? {}) as Record<string, unknown>;
  if (typeof name !== "string" || !name || (kind !== "buy" && kind !== "sale")
    || !isDay(date) || !isDay(filed) || !isCount(shares) || !shares || !isCount(price) || !price) return [];
  return [{ name, kind, date, filed, shares, price }];
}

/** Null means the stored row cannot be trusted; no row means nothing is stored yet. */
export function readInsiders(row: unknown): Insiders | null {
  if (row === null) return {};
  const { items, totals, fetched_at } = row as Record<string, unknown>;
  const fetched = Date.parse(String(fetched_at));
  const { buys, bought, sales, sold } = (totals ?? {}) as Record<string, unknown>;
  if (!Array.isArray(items) || Number.isNaN(fetched)
    || !isCount(buys) || !isCount(bought) || !isCount(sales) || !isCount(sold)) return null;
  return { fetched, trades: items.flatMap(readTrade), totals: { buys, bought, sales, sold } };
}
