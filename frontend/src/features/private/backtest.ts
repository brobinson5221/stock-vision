// What a screen picked on an earlier session did afterwards, from each session's last price.
import { browseRows, StockRangeError, type ScreenerRow } from "../screener/browse.ts";
import type { SavedFilter } from "../screener/filters";
import { previousSession } from "./market.ts";

const MOVERS = 20;

export interface Day {
  session_date: string;
  cutoff: string;
  closes: Map<string, number>;
}

/** Oldest first. Null on anything unexpected. */
export function readDailyCloses(values: unknown): Day[] | null {
  if (!Array.isArray(values)) return null;
  const days: Day[] = [];
  for (const value of values as Record<string, unknown>[]) {
    const { session_date, cutoff, closes } = value ?? {};
    if (typeof session_date !== "string" || typeof cutoff !== "string" || !Number.isFinite(Date.parse(cutoff)) ||
      typeof closes !== "object" || closes === null) return null;
    const entries = Object.entries(closes);
    if (!entries.every(([, close]) => typeof close === "number" && close > 0)) return null;
    days.push({ session_date, cutoff, closes: new Map(entries as [string, number][]) });
  }
  return days.sort((a, b) => a.session_date.localeCompare(b.session_date));
}

export type Screen = "gainers" | "losers" | SavedFilter;

export interface Pick {
  symbol: string;
  then: number;
  latest: number;
  /** Fraction of the picked price. */
  change: number;
}

export type Backtest =
  | { reason: string }
  | {
    from: Day;
    to: Day;
    sessions: number;
    picks: Pick[];
    /** Picks with no latest price, left out of the average. */
    missing: number;
    average: number;
    rose: number;
    /** The same span for every stock with both prices. */
    market: number;
  };

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

function screened(
  screen: Screen, rows: readonly ScreenerRow[], days: readonly Day[], start: number,
): string[] | { reason: string } {
  const from = days[start];
  if (typeof screen === "string") {
    const before = days[start - 1];
    if (!before || previousSession(from.session_date)?.date !== before.session_date) {
      return { reason: "The session before that day isn’t stored, so its movers can’t be worked out." };
    }
    const sign = screen === "gainers" ? 1 : -1;
    return rows.flatMap(({ symbol }) => {
      const was = before.closes.get(symbol);
      const is = from.closes.get(symbol);
      const move = was === undefined || is === undefined ? 0 : sign * (is / was - 1);
      return move > 0 ? [{ symbol, move }] : [];
    }).sort((a, b) => b.move - a.move || a.symbol.localeCompare(b.symbol)).slice(0, MOVERS).map(({ symbol }) => symbol);
  }
  // Only today's market cap, P/E and yield are stored, which nobody knew back then.
  if (Object.entries(screen.ranges).some(([bound, value]) => !bound.endsWith("_price") && value?.trim())) {
    return { reason: "This filter uses market cap, P/E or dividend yield. Only today’s values are stored, so it can’t be tested." };
  }
  const then = rows.map((row) => ({ ...row, price: from.closes.get(row.symbol) ?? null }))
    .filter((row) => row.price !== null);
  try {
    return browseRows(then, {
      q: screen.q, sector: screen.sector, ranges: screen.ranges,
      sortBy: "symbol", sortDir: "asc", offset: 0, limit: then.length,
    }).items.map(({ symbol }) => symbol);
  } catch (error) {
    if (error instanceof StockRangeError) return { reason: "This filter has an invalid range." };
    throw error;
  }
}

export function backtest(screen: Screen, rows: readonly ScreenerRow[], days: readonly Day[], start: number): Backtest {
  const from = days[start];
  const to = days[days.length - 1];
  if (!from || from === to) return { reason: "At least one later session is needed." };
  const symbols = screened(screen, rows, days, start);
  if ("reason" in symbols) return symbols;
  const after = (symbol: string): Pick | undefined => {
    const then = from.closes.get(symbol);
    const latest = to.closes.get(symbol);
    return then === undefined || latest === undefined ? undefined : { symbol, then, latest, change: latest / then - 1 };
  };
  const picks = symbols.flatMap((symbol) => after(symbol) ?? []).sort((a, b) => b.change - a.change);
  if (picks.length === 0) {
    return { reason: symbols.length ? "None of the picked stocks has a latest price." : "No stocks matched that day." };
  }
  const all = rows.flatMap(({ symbol }) => after(symbol) ?? []);
  return {
    from, to, sessions: days.length - 1 - start, picks,
    missing: symbols.length - picks.length,
    average: mean(picks.map((pick) => pick.change)),
    rose: picks.filter((pick) => pick.change > 0).length,
    market: mean(all.map((pick) => pick.change)),
  };
}
