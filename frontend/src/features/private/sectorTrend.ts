// Each sector's change over the latest ten sessions beside the ten before.
import type { ScreenerRow } from "../screener/browse";
import { median } from "../screener/compareMath.ts";
import type { Day } from "./backtest.ts";
import { UNCLASSIFIED } from "./data.ts";
import { formatDay, INTERVAL, previousSession, sessionOn } from "./market.ts";
import { splitsAreOld, splitsCoverFrom, type Splits } from "./splits.ts";

export const SPAN = 10;

export interface Trend {
  /** Fractions: the median stock's change over the earlier and the latest span. */
  earlier: number;
  latest: number;
  /** Percentage points, latest minus earlier, as shown. */
  difference: number;
}

export type SectorTrends =
  | { reason: string }
  | {
    /** Session dates. */
    start: string;
    middle: string;
    end: string;
    /** Largest difference first. */
    sectors: (Trend & { sector: string })[];
    /** Every stock, unless fewer than half can be compared. */
    market: Trend | undefined;
  };

function trend(changes: [number, number][], size: number): Trend | undefined {
  // Fewer than half cannot speak for the group, as in the heat strip.
  if (changes.length === 0 || changes.length * 2 < size) return undefined;
  const earlier = median(changes.map(([value]) => value))!;
  const latest = median(changes.map(([, value]) => value))!;
  return { earlier, latest, difference: Math.round((latest - earlier) * 1e4) / 100 };
}

/** The session `count` before `date`, or undefined outside the calendar. */
function back(date: string, count: number): string | undefined {
  let found: string | undefined = date;
  for (let step = 0; step < count && found; step += 1) found = previousSession(found)?.date;
  return found;
}

/** `days` is oldest first, as readDailyCloses returns it. `shown` is the shown session's date. */
export function sectorTrends(
  rows: readonly ScreenerRow[], days: readonly Day[], shown: string, splits: Splits | null | undefined, now: number,
): SectorTrends {
  // Without a current list a 4-for-1 split would rank as a 75% fall.
  if (!splits || splitsAreOld(splits, now)) {
    return { reason: "Sector trends need a current stock split list, so they can’t be shown right now." };
  }
  if (days.length === 0) return { reason: "No daily prices are stored yet." };
  const byDate = new Map(days.map((day) => [day.session_date, day]));
  // Only a day collected to its close has that session's last price.
  const full = (date: string) => {
    const day = byDate.get(date);
    const session = sessionOn(date);
    return day && session && session !== "unavailable" && Date.parse(day.cutoff) >= session.close - INTERVAL
      ? day : undefined;
  };
  const end = full(shown) ? shown : previousSession(shown)?.date;
  const middle = end && back(end, SPAN);
  const start = middle && back(middle, SPAN);
  if (!end || !middle || !start) return { reason: "Market calendar unavailable, so sessions can't be counted." };
  if (start < days[0].session_date) {
    return {
      reason: `Not enough history yet. This compares the latest ${SPAN} sessions with the ${SPAN} before, so it ` +
        `needs prices from ${formatDay(start)}. Stored prices start ${formatDay(days[0].session_date)}.`,
    };
  }
  if (start < splitsCoverFrom(splits)) {
    return { reason: "Stock split data does not reach back far enough, so these weeks can’t be compared." };
  }
  const [from, between, to] = [start, middle, end].map(full);
  if (!from || !between || !to) {
    const missing = [start, middle, end].filter((date) => !full(date)).map(formatDay);
    return { reason: `A full day of prices isn't stored for ${missing.join(" or ")}, so the weeks can't be compared.` };
  }

  // What one share's earlier price is worth after the splits between the two days.
  const restated = (symbol: string, price: number, after: string, through: string) =>
    splits.rows.reduce((value, split) =>
      split.symbol === symbol && split.ex_date > after && split.ex_date <= through
        ? (value * split.old_rate) / split.new_rate : value, price);

  const all: [number, number][] = [];
  const bySector = new Map<string, [number, number][]>();
  const sizes = new Map<string, number>();
  for (const { symbol, sector } of rows) {
    sizes.set(sector, (sizes.get(sector) ?? 0) + 1);
    const first = from.closes.get(symbol);
    const second = between.closes.get(symbol);
    const last = to.closes.get(symbol);
    if (first === undefined || second === undefined || last === undefined) continue;
    const changes: [number, number] = [
      second / restated(symbol, first, start, middle) - 1,
      last / restated(symbol, second, middle, end) - 1,
    ];
    all.push(changes);
    const list = bySector.get(sector) ?? [];
    list.push(changes);
    bySector.set(sector, list);
  }
  const sectors = [...bySector]
    .filter(([sector]) => sector !== UNCLASSIFIED)
    .flatMap(([sector, list]) => {
      const found = trend(list, sizes.get(sector)!);
      return found ? [{ sector, ...found }] : [];
    })
    .sort((a, b) => b.difference - a.difference || a.sector.localeCompare(b.sector));
  if (sectors.length === 0) return { reason: "Too few stocks have all three stored prices to compare any sector." };
  return { start, middle, end, sectors, market: trend(all, rows.length) };
}
