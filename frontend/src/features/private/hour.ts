// What moved most between the stored sweep about an hour ago and the shown prices.
import type { ScreenerRow } from "../screener/browse";
import { OLDER_BAR } from "./market.ts";
import type { TodaySnapshot } from "./today.ts";

const TOP = 25;

export interface HourBaseline {
  latest: number;
  /** Null when no stored sweep is close to an hour before the latest one. */
  start: { cutoff: string; prices: Map<string, number> } | null;
}

/** Null on anything unexpected: the list then says it is unavailable. */
export function readHourBaseline(value: unknown): HourBaseline | null {
  const { latest_cutoff: latestCutoff, cutoff, rows } = (value ?? {}) as Record<string, unknown>;
  const latest = typeof latestCutoff === "string" ? Date.parse(latestCutoff) : Number.NaN;
  if (!Number.isFinite(latest)) return null;
  if (cutoff === null) return { latest, start: null };
  const startAt = typeof cutoff === "string" ? Date.parse(cutoff) : Number.NaN;
  if (!Number.isFinite(startAt) || !Array.isArray(rows)) return null;
  const prices = new Map<string, number>();
  for (const row of rows as Record<string, unknown>[]) {
    // A price that was already old at the start is not the price an hour ago.
    if (typeof row?.symbol === "string" && typeof row.close === "number" && row.close > 0 &&
      typeof row.bar_end === "string" && Date.parse(row.bar_end) >= startAt - OLDER_BAR) {
      prices.set(row.symbol, row.close);
    }
  }
  return { latest, start: { cutoff: cutoff as string, prices } };
}

export interface HourMove {
  symbol: string;
  before: number;
  now: number;
  /** Fraction of the earlier price. */
  move: number;
}

export type HourMoves =
  | { reason: string }
  | { from: string; to: string; total: number; left: number; stocks: HourMove[] };

export function findHourMoves(
  rows: readonly ScreenerRow[], snapshot: NonNullable<TodaySnapshot>, { start }: HourBaseline,
): HourMoves {
  if (!start) {
    return { reason: "No collected prices from about an hour earlier in this session to compare with." };
  }
  const found: HourMove[] = [];
  let compared = 0;
  for (const { symbol, price, older_bar: older } of rows) {
    const before = start.prices.get(symbol);
    if (price === null || older || before === undefined) continue;
    compared += 1;
    if (price !== before) found.push({ symbol, before, now: price, move: (price - before) / before });
  }
  // An empty list must mean nothing moved, never that nothing could be checked.
  if (compared === 0) return { reason: "No stock has a collected price at both times." };
  found.sort((a, b) => Math.abs(b.move) - Math.abs(a.move) || a.symbol.localeCompare(b.symbol));
  return {
    from: start.cutoff, to: snapshot.cutoff, total: found.length, left: rows.length - compared,
    stocks: found.slice(0, TOP),
  };
}
