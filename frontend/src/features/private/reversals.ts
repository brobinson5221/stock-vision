// Stocks on one side of the last close at the day's first price and on the other side now.
import type { ScreenerRow } from "../screener/browse";
import type { Baseline, Baselines } from "./changes";
import type { PrivateSnapshot } from "./data";
import { openingPrices } from "./gaps.ts";

/** How far from the last close a stock must be, both this morning and now. */
export const SWING = 0.01;
const TOP = 25;

export interface Reversal {
  row: ScreenerRow;
  now: number;
  /** Fractions of the last close. */
  morning: number;
  since: number;
}

export interface Side { total: number; stocks: Reversal[] }

export function findReversals(
  rows: readonly ScreenerRow[], baselines: Baselines | null | undefined, snapshot: PrivateSnapshot | null,
): { reason: string } | { open: Baseline; close: Baseline; up: Side; down: Side } {
  const found = openingPrices(rows, baselines, snapshot);
  if ("reason" in found) return found;
  const up: Reversal[] = [];
  const down: Reversal[] = [];
  for (const { row, lastClose, opened, now } of found.stocks) {
    // Rounded so that exactly 1% counts.
    const from = (price: number) => Math.round(((price - lastClose) / lastClose) * 1e10) / 1e10;
    const morning = from(opened);
    const since = from(now);
    if (Math.abs(morning) < SWING || Math.abs(since) < SWING || morning > 0 === since > 0) continue;
    (since > 0 ? up : down).push({ row, now, morning, since });
  }
  const side = (stocks: Reversal[]): Side => {
    const size = (item: Reversal) => Math.abs(item.since - item.morning);
    stocks.sort((a, b) => size(b) - size(a) || a.row.symbol.localeCompare(b.row.symbol));
    return { total: stocks.length, stocks: stocks.slice(0, TOP) };
  };
  return { open: found.open, close: found.close, up: side(up), down: side(down) };
}
