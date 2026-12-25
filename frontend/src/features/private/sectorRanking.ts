// One sector's stocks ranked by their change since the last close, against the sector's median.
import type { ScreenerRow } from "../screener/browse";
import { baselineFor, type Baselines } from "./changes.ts";
import type { PrivateSnapshot } from "./data.ts";
import { sectorMoves } from "./sectors.ts";

export interface RankedStock {
  row: ScreenerRow;
  /** Percent since the last close. */
  change?: number;
  /** Percentage points above the sector's median. */
  gap?: number;
}

/** Largest rise first; stocks that cannot be compared come last. */
export function rankSector(
  rows: readonly ScreenerRow[], sector: string, baselines: Baselines | null | undefined, snapshot: PrivateSnapshot | null,
) {
  const members = rows.filter((row) => row.sector === sector);
  const moves = sectorMoves(members, baselines, snapshot);
  const median = moves?.sectors[0]?.change;
  const stocks: RankedStock[] = members.map((row) => {
    // A sector of one stock has that stock's change as its median, so the heat strip's rule decides both.
    const change = sectorMoves([row], baselines, snapshot)?.sectors[0]?.change;
    return { row, change, gap: change === undefined || median === undefined ? undefined : change - median };
  });
  stocks.sort((a, b) => (b.change ?? -Infinity) - (a.change ?? -Infinity) || a.row.symbol.localeCompare(b.row.symbol));
  // Its own lookup: a sector too thin for a median still shows which close its stocks are measured from.
  const close = stocks.some((stock) => stock.change !== undefined)
    ? baselineFor(baselines, "close", snapshot) : undefined;
  return { close, median, stocks };
}
