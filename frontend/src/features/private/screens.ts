// One-tap starter screens: a fixed rule each, run over the rows already loaded.
import type { StockQuery } from "../screener/api";
import { browseRows, type ScreenerRow } from "../screener/browse.ts";
import { baselineFor, withChange, type Baselines } from "./changes.ts";
import type { PrivateSnapshot } from "./data";

/** A yield this high or higher, in percent, carries the caution. */
export const HIGH_YIELD = 6;

export interface StarterScreen {
  id: string;
  label: string;
  /** Said under the buttons; must match ranges, today, and sort. */
  rule: string;
  ranges: StockQuery["ranges"];
  /** Set when the rule needs today's change. */
  today?: (change: number) => boolean;
  sortBy: StockQuery["sortBy"];
  sortDir: StockQuery["sortDir"];
}

export const STARTER_SCREENS: readonly StarterScreen[] = [
  {
    id: "cheap-rising", label: "Low P/E and rising",
    rule: "P/E from 0.01 to 15, and up today. Biggest rise first.",
    ranges: { min_pe_ratio: "0.01", max_pe_ratio: "15" },
    today: (change) => change > 0, sortBy: "change_pct", sortDir: "desc",
  },
  {
    id: "big-down", label: "Big companies down today",
    rule: "Market cap of $200B or more, and down 1% or more today. Biggest fall first.",
    ranges: { min_market_cap: "200B" },
    today: (change) => change <= -1, sortBy: "change_pct", sortDir: "asc",
  },
  {
    id: "big-up", label: "Up 3% or more today",
    rule: "Up 3% or more today. Biggest rise first.",
    ranges: {}, today: (change) => change >= 3, sortBy: "change_pct", sortDir: "desc",
  },
  {
    id: "cheap-large", label: "Large with a low P/E",
    rule: "Market cap of $50B or more, and P/E from 0.01 to 15. Lowest P/E first.",
    ranges: { min_market_cap: "50B", min_pe_ratio: "0.01", max_pe_ratio: "15" },
    sortBy: "pe_ratio", sortDir: "asc",
  },
  {
    id: "dividends", label: "Dividend payers",
    rule: "Pays a dividend, highest yield first. Stocks with no yield available are left out. " +
      `A yield of ${HIGH_YIELD}% or more is marked “High, may not last”: a yield that high often ` +
      "follows a falling price, and the payout may be cut. An unmarked payout can be cut too.",
    ranges: { min_dividend_yield: "0.01" }, sortBy: "dividend_yield", sortDir: "desc",
  },
];

export type ScreenResult = { reason: string } | { matches: ScreenerRow[] };

export function runScreen(
  screen: StarterScreen,
  rows: readonly ScreenerRow[],
  baselines: Baselines | null | undefined,
  snapshot: PrivateSnapshot | null,
  /** False while market cap and P/E are loading or unreadable. */
  hasFundamentals: boolean,
): ScreenResult {
  const usesFundamentals = Object.keys(screen.ranges).length > 0;
  // An empty list must mean nothing matched, never that nothing could be checked.
  if (usesFundamentals && !hasFundamentals) return { reason: "Market cap and P/E are not available right now." };
  if (screen.sortBy === "dividend_yield" && !rows.some((row) => row.dividend_yield != null)) {
    return { reason: "Dividend yields are not available right now." };
  }
  let candidates = rows;
  if (screen.today) {
    if (baselines === undefined) return { reason: "Loading comparison prices…" };
    if (baselines === null) return { reason: "Comparison prices are unavailable right now." };
    const first = baselineFor(baselines, "movers", snapshot);
    const changed = withChange(rows, first).filter((row) => row.change_pct != null);
    if (changed.length === 0) return { reason: "There are no comparison prices for today yet." };
    candidates = changed.filter((row) => screen.today?.(row.change_pct as number));
  }
  const { ranges, sortBy, sortDir } = screen;
  const query = { limit: candidates.length, offset: 0, q: "", sector: "", ranges, sortBy, sortDir };
  return { matches: browseRows(candidates, query).items };
}
