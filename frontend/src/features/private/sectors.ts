// Each S&P 500 sector's median stock change since the previous session's last collected price.
import type { ScreenerRow } from "../screener/browse";
import { median } from "../screener/compareMath.ts";
import { baselineFor, type Baseline, type Baselines } from "./changes.ts";
import { UNCLASSIFIED, type PrivateSnapshot } from "./data.ts";
import { lastCloseSession } from "./gaps.ts";
import { OLDER_BAR } from "./market.ts";

export interface SectorMoves {
  close: Baseline;
  /** Percent, largest rise first. */
  sectors: { sector: string; change: number }[];
}

/** Undefined when there is nothing that can honestly be called a move since the last close. */
export function sectorMoves(
  rows: readonly ScreenerRow[], baselines: Baselines | null | undefined, snapshot: PrivateSnapshot | null,
): SectorMoves | undefined {
  const close = baselineFor(baselines, "close", snapshot);
  if (!snapshot || !close) return undefined;
  const before = lastCloseSession(snapshot.session_date, close);
  if (typeof before !== "object") return undefined;

  const changes = new Map<string, number[]>();
  const sizes = new Map<string, number>();
  for (const { symbol, sector, price, older_bar } of rows) {
    sizes.set(sector, (sizes.get(sector) ?? 0) + 1);
    const last = close.prices.get(symbol);
    if (price === null || older_bar || last === undefined || sector === UNCLASSIFIED) continue;
    if (!((close.barEnds.get(symbol) ?? 0) >= before.close - OLDER_BAR)) continue;
    const list = changes.get(sector) ?? [];
    list.push(((price - last) / last) * 100);
    changes.set(sector, list);
  }
  const sectors = [...changes]
    // Fewer than half of a sector's stocks cannot speak for it.
    .filter(([sector, list]) => list.length * 2 >= sizes.get(sector)!)
    .map(([sector, list]) => ({ sector, change: median(list)! }))
    .sort((a, b) => b.change - a.change || a.sector.localeCompare(b.sector));
  return sectors.length ? { close, sectors } : undefined;
}
