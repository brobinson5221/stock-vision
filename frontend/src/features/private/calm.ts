// How far each stock swings in a day, from the stored half-hour prices.
import type { PrivateSnapshot } from "./data";
import type { Histories } from "./history";
import { INTERVAL } from "./market.ts";

// Fewer half-hour prices than this is not a day's swing; an early-close day has about seven.
const FEWEST = 7;

export interface Swing {
  symbol: string;
  /** Average over the sessions of (high - low) / low, as a fraction. */
  swing: number;
}

export interface Swings {
  sessions: number;
  /** True while the shown session is still trading, so it is not counted. */
  todayLeftOut: boolean;
  /** Stocks without prices in every counted session. */
  leftOut: number;
  /** Jumpiest first. */
  ranked: Swing[];
}

export function findSwings(history: Histories, snapshot: PrivateSnapshot | null): Swings {
  const todayLeftOut = !!snapshot && history.session_date === snapshot.session_date &&
    Date.parse(snapshot.cutoff) < Date.parse(snapshot.session_close) - INTERVAL;
  const stocks = [...history.bySymbol].map(([symbol, { week, weekDays }]) => {
    const days = new Map<number, number[]>();
    week.forEach((price, index) => {
      const day = weekDays[index];
      const prices = days.get(day);
      if (prices) prices.push(price);
      else days.set(day, [price]);
    });
    return { symbol, days };
  });
  // A session counts when collection covered enough of it for any stock.
  const counted = new Set<number>();
  for (const { days } of stocks) {
    for (const [day, prices] of days) {
      if (prices.length >= FEWEST && !(todayLeftOut && day === 1)) counted.add(day);
    }
  }
  const ranked: Swing[] = [];
  for (const { symbol, days } of stocks) {
    let total = 0;
    let found = 0;
    for (const day of counted) {
      const prices = days.get(day);
      if (!prices || prices.length < FEWEST) continue;
      const low = Math.min(...prices);
      total += (Math.max(...prices) - low) / low;
      found += 1;
    }
    // The same sessions for every stock, so a quiet week can't pass for a calm stock.
    if (found > 0 && found === counted.size) ranked.push({ symbol, swing: total / found });
  }
  ranked.sort((a, b) => b.swing - a.swing || a.symbol.localeCompare(b.symbol));
  return { sessions: counted.size, todayLeftOut, leftOut: stocks.length - ranked.length, ranked };
}
