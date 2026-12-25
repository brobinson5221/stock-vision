// Stocks that have gone one way since the last close while their sector's median went the other.
import type { ScreenerRow } from "../screener/browse";
import { baselineFor, type Baseline, type Baselines } from "./changes.ts";
import type { PrivateSnapshot } from "./data.ts";
import { lastCloseSession } from "./gaps.ts";
import { sectorMoves } from "./sectors.ts";

/** Percent, in opposite directions, that both the stock and its sector must have moved. */
export const MINIMUM_MOVE = 0.5;
const TOP = 25;

export interface Opposite {
  row: ScreenerRow;
  /** Percent since the last close. */
  change: number;
  /** Its sector's median, in percent. */
  sector: number;
}

export interface Group { total: number; stocks: Opposite[] }

export function againstSector(
  rows: readonly ScreenerRow[], baselines: Baselines | null | undefined, snapshot: PrivateSnapshot | null,
): { reason: string } | { close: Baseline; up: Group; down: Group } {
  if (baselines === undefined) return { reason: "Loading comparison prices…" };
  if (baselines === null) return { reason: "Comparison prices are unavailable right now." };
  const close = baselineFor(baselines, "close", snapshot);
  if (!snapshot || !close) return { reason: "There are no comparison prices for this list yet." };
  const moves = sectorMoves(rows, baselines, snapshot);
  if (!moves) {
    const before = lastCloseSession(snapshot.session_date, close);
    return { reason: typeof before === "string" ? before : "Too few current prices to work out the sectors’ moves." };
  }
  const medians = new Map(moves.sectors.map(({ sector, change }) => [sector, change]));
  // Rounded so that exactly the minimum counts.
  const moved = (value: number) => Math.round(value * 1e8) / 1e8;
  const up: Opposite[] = [];
  const down: Opposite[] = [];
  for (const row of rows) {
    const change = moves.changes.get(row.symbol);
    const sector = medians.get(row.sector);
    if (change === undefined || sector === undefined) continue;
    if (moved(change) >= MINIMUM_MOVE && moved(sector) <= -MINIMUM_MOVE) up.push({ row, change, sector });
    else if (moved(change) <= -MINIMUM_MOVE && moved(sector) >= MINIMUM_MOVE) down.push({ row, change, sector });
  }
  // Furthest from its sector first.
  const group = (found: Opposite[]): Group => {
    found.sort((a, b) =>
      Math.abs(b.change - b.sector) - Math.abs(a.change - a.sector) || a.row.symbol.localeCompare(b.row.symbol));
    return { total: found.length, stocks: found.slice(0, TOP) };
  };
  return { close, up: group(up), down: group(down) };
}
