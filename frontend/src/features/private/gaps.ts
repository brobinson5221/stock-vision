// Stocks that opened well away from the previous session's last collected price.
import type { ScreenerRow } from "../screener/browse";
import { baselineFor, type Baseline, type Baselines } from "./changes.ts";
import type { PrivateSnapshot } from "./data";
import { INTERVAL, OLDER_BAR, previousSession, sessionOn, type Session } from "./market.ts";

const GAP = 0.02;

export interface Gap {
  symbol: string;
  lastClose: number;
  opened: number;
  /** Fraction of the last close. */
  gap: number;
  now: number;
  /** The loaded row, which says when its price is from. */
  row: ScreenerRow;
  /** Fraction of the opening price. */
  sinceOpen: number;
  filled: boolean;
}

export type Gaps =
  | { reason: string }
  | { open: Baseline; close: Baseline; up: Gap[]; down: Gap[] };

/**
 * The session before the shown one, if the stored comparison prices are from its close. A string says
 * why they are not; undefined is past the calendar's years.
 */
export function lastCloseSession(sessionDate: string, close: Baseline): Session | string | undefined {
  const before = previousSession(sessionDate);
  if (!before) return undefined;
  if (close.session_date !== before.date) return "Nothing was collected in the previous session, so there is no last close.";
  if (Date.parse(close.cutoff) < before.close - INTERVAL) {
    return "Collection stopped early in the previous session, so there is no last close.";
  }
  return before;
}

export interface Opening {
  row: ScreenerRow;
  lastClose: number;
  opened: number;
  now: number;
}

/** Each stock's last close, first price of the day and price now, or why they can't be compared. */
export function openingPrices(
  rows: readonly ScreenerRow[], baselines: Baselines | null | undefined, snapshot: PrivateSnapshot | null,
): { reason: string } | { open: Baseline; close: Baseline; stocks: Opening[] } {
  if (baselines === undefined) return { reason: "Loading comparison prices…" };
  if (baselines === null) return { reason: "Comparison prices are unavailable right now." };
  const open = baselineFor(baselines, "movers", snapshot);
  const close = baselineFor(baselines, "close", snapshot);
  if (!snapshot || !open || !close) return { reason: "There are no comparison prices for this view yet." };

  const today = sessionOn(snapshot.session_date);
  const before = lastCloseSession(snapshot.session_date, close);
  if (!today || today === "unavailable" || before === undefined) {
    return { reason: "Market calendar unavailable, so gaps can't be checked." };
  }
  if (typeof before === "string") return { reason: before };
  // Only the first scheduled sweep stands in for the open.
  if (Date.parse(open.cutoff) > today.open + INTERVAL) {
    return { reason: "Today’s first sweep is missing, so there is no opening price." };
  }

  const openEnd = Date.parse(open.cutoff) - OLDER_BAR;
  const stocks: Opening[] = [];
  for (const row of rows) {
    const { symbol, price: now } = row;
    const lastClose = close.prices.get(symbol);
    const opened = open.prices.get(symbol);
    if (now === null || lastClose === undefined || opened === undefined) continue;
    // A passing sweep can still carry one stock's old bar.
    if (!((close.barEnds.get(symbol) ?? 0) >= before.close - OLDER_BAR && (open.barEnds.get(symbol) ?? 0) >= openEnd)) continue;
    stocks.push({ row, lastClose, opened, now });
  }
  // An empty list must mean nothing was found, never that nothing could be checked.
  if (stocks.length === 0) return { reason: "No stock has usable prices to compare right now." };
  return { open, close, stocks };
}

export function findGaps(
  rows: readonly ScreenerRow[], baselines: Baselines | null | undefined, snapshot: PrivateSnapshot | null,
): Gaps {
  const found = openingPrices(rows, baselines, snapshot);
  if ("reason" in found) return found;
  const { open, close, stocks } = found;
  const up: Gap[] = [];
  const down: Gap[] = [];
  for (const { row, lastClose, opened, now } of stocks) {
    const { symbol } = row;
    // Rounded so that exactly 2% counts.
    const gap = Math.round(((opened - lastClose) / lastClose) * 1e10) / 1e10;
    if (Math.abs(gap) < GAP) continue;
    (gap > 0 ? up : down).push({
      symbol, lastClose, opened, gap, now, row, sinceOpen: (now - opened) / opened,
      filled: gap > 0 ? now <= lastClose : now >= lastClose,
    });
  }
  const largest = (a: Gap, b: Gap) => Math.abs(b.gap) - Math.abs(a.gap) || a.symbol.localeCompare(b.symbol);
  return { open, close, up: up.sort(largest), down: down.sort(largest) };
}
