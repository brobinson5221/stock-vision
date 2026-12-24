// Stocks that opened well away from the previous session's last collected price.
import type { ScreenerRow } from "../screener/browse";
import { baselineFor, type Baseline, type Baselines } from "./changes.ts";
import type { PrivateSnapshot } from "./data";
import { INTERVAL, OLDER_BAR, previousSession, sessionOn } from "./market.ts";

const GAP = 0.02;

export interface Gap {
  symbol: string;
  lastClose: number;
  opened: number;
  /** Fraction of the last close. */
  gap: number;
  now: number;
  /** Fraction of the opening price. */
  sinceOpen: number;
  filled: boolean;
}

export type Gaps =
  | { reason: string }
  | { open: Baseline; close: Baseline; up: Gap[]; down: Gap[] };

export function findGaps(
  rows: readonly ScreenerRow[], baselines: Baselines | null | undefined, snapshot: PrivateSnapshot | null,
): Gaps {
  if (baselines === undefined) return { reason: "Loading comparison prices…" };
  if (baselines === null) return { reason: "Comparison prices are unavailable right now." };
  const open = baselineFor(baselines, "movers", snapshot);
  const close = baselineFor(baselines, "close", snapshot);
  if (!snapshot || !open || !close) return { reason: "There are no comparison prices for this view yet." };

  const today = sessionOn(snapshot.session_date);
  const before = previousSession(snapshot.session_date);
  if (!today || today === "unavailable" || !before) {
    return { reason: "Market calendar unavailable, so gaps can't be checked." };
  }
  if (close.session_date !== before.date) return { reason: "Nothing was collected in the previous session, so there is no last close." };
  if (Date.parse(close.cutoff) < before.close - INTERVAL) {
    return { reason: "Collection stopped early in the previous session, so there is no last close." };
  }
  // Only the first scheduled sweep stands in for the open.
  if (Date.parse(open.cutoff) > today.open + INTERVAL) {
    return { reason: "Today’s first sweep is missing, so there is no opening price." };
  }

  const openEnd = Date.parse(open.cutoff) - OLDER_BAR;
  const up: Gap[] = [];
  const down: Gap[] = [];
  for (const { symbol, price: now } of rows) {
    const lastClose = close.prices.get(symbol);
    const opened = open.prices.get(symbol);
    if (now === null || lastClose === undefined || opened === undefined) continue;
    // A passing sweep can still carry one stock's old bar.
    if (!((close.barEnds.get(symbol) ?? 0) >= before.close - OLDER_BAR && (open.barEnds.get(symbol) ?? 0) >= openEnd)) continue;
    // Rounded so that exactly 2% counts.
    const gap = Math.round(((opened - lastClose) / lastClose) * 1e10) / 1e10;
    if (Math.abs(gap) < GAP) continue;
    (gap > 0 ? up : down).push({
      symbol, lastClose, opened, gap, now, sinceOpen: (now - opened) / opened,
      filled: gap > 0 ? now <= lastClose : now >= lastClose,
    });
  }
  const largest = (a: Gap, b: Gap) => Math.abs(b.gap) - Math.abs(a.gap) || a.symbol.localeCompare(b.symbol);
  return { open, close, up: up.sort(largest), down: down.sort(largest) };
}
