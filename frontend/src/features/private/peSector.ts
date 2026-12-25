// Whether a stock's P/E is high or low for its own sector. A missing, zero, or negative P/E
// (no profit) is never counted or compared, so a loss never looks cheap.
import type { ScreenerRow } from "../screener/browse";
import { median, usablePe } from "../screener/compareMath.ts";
import { UNCLASSIFIED } from "./data.ts";

/** Fewer profitable stocks than this cannot speak for a sector. */
const FEWEST = 3;

/** Each sector's middle P/E. A sector without enough to compare has none. */
export function sectorPes(rows: readonly ScreenerRow[]): Map<string, number> {
  const bySector = new Map<string, number[]>();
  for (const { sector, pe_ratio } of rows) {
    const pe = usablePe(pe_ratio);
    if (pe === null || sector === UNCLASSIFIED) continue;
    const list = bySector.get(sector) ?? [];
    list.push(pe);
    bySector.set(sector, list);
  }
  return new Map([...bySector].filter(([, list]) => list.length >= FEWEST)
    .map(([sector, list]) => [sector, median(list)!]));
}

export function peText(pe: number | null, middle: number | undefined): string {
  if (pe === null) return "No P/E";
  if (pe <= 0) return "No profit";
  if (middle === undefined) return "Too few to compare";
  const percent = Math.round((pe / middle - 1) * 100);
  return percent === 0 ? "At the middle" : `${Math.abs(percent)}% ${percent < 0 ? "below" : "above"}`;
}
