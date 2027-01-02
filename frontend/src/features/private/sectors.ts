// Each S&P 500 sector's median stock change since the previous session's last collected price,
// and each stock's change against that and against the median of all the stocks.
import type { ScreenerRow } from "../screener/browse";
import { median } from "../screener/compareMath.ts";
import { baselineFor, type Baseline, type Baselines } from "./changes.ts";
import { indexRows, UNCLASSIFIED, type PrivateSnapshot } from "./data.ts";
import { lastCloseSession } from "./gaps.ts";
import { OLDER_BAR } from "./market.ts";

export interface SectorMoves {
  close: Baseline;
  /** Percent, largest rise first. */
  sectors: { sector: string; change: number }[];
  /** Percent, for each stock that can be compared. */
  changes: Map<string, number>;
  /** The median of all of them, unless fewer than half the stocks can be compared. */
  market: number | undefined;
}

/** Undefined when there is nothing that can honestly be called a move since the last close. */
export function sectorMoves(
  rows: readonly ScreenerRow[], baselines: Baselines | null | undefined, snapshot: PrivateSnapshot | null,
): SectorMoves | undefined {
  const close = baselineFor(baselines, "close", snapshot);
  if (!snapshot || !close) return undefined;
  const before = lastCloseSession(snapshot.session_date, close);
  if (typeof before !== "object") return undefined;

  const changes = new Map<string, number>();
  const bySector = new Map<string, number[]>();
  const sizes = new Map<string, number>();
  for (const { symbol, sector, price, older_bar } of rows) {
    sizes.set(sector, (sizes.get(sector) ?? 0) + 1);
    const last = close.prices.get(symbol);
    if (price === null || older_bar || last === undefined) continue;
    if (!((close.barEnds.get(symbol) ?? 0) >= before.close - OLDER_BAR)) continue;
    const change = ((price - last) / last) * 100;
    changes.set(symbol, change);
    if (sector === UNCLASSIFIED) continue;
    const list = bySector.get(sector) ?? [];
    list.push(change);
    bySector.set(sector, list);
  }
  const sectors = [...bySector]
    // Fewer than half of a sector's stocks cannot speak for it.
    .filter(([sector, list]) => list.length * 2 >= sizes.get(sector)!)
    .map(([sector, list]) => ({ sector, change: median(list)! }))
    .sort((a, b) => b.change - a.change || a.sector.localeCompare(b.sector));
  const members = indexRows(rows);
  const compared = members.flatMap(({ symbol }) => changes.get(symbol) ?? []);
  const market = compared.length * 2 >= members.length ? median(compared) ?? undefined : undefined;
  return sectors.length ? { close, sectors, changes, market } : undefined;
}

export interface Strength {
  /** Percentage points above the median S&P 500 stock. */
  market?: number;
  /** Percentage points above the median stock of its sector. */
  sector?: number;
}

export function relativeStrength(rows: readonly ScreenerRow[], moves: SectorMoves): Map<string, Strength> {
  const sectors = new Map(moves.sectors.map(({ sector, change }) => [sector, change]));
  return new Map(rows.flatMap(({ symbol, sector }) => {
    const change = moves.changes.get(symbol);
    if (change === undefined) return [];
    const peers = sectors.get(sector);
    return [[symbol, {
      market: moves.market === undefined ? undefined : change - moves.market,
      sector: peers === undefined ? undefined : change - peers,
    }]];
  }));
}
