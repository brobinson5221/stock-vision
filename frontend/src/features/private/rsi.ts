// The relative strength index (Wilder, 14 sessions) from the stored daily closes.
import type { ScreenerRow } from "../screener/browse.ts";
import type { Day } from "./backtest.ts";
import { previousSession } from "./market.ts";
import type { Splits } from "./splits.ts";

const PERIOD = 14;
/** The fewest prices that give a value: 14 changes. */
export const RSI_PRICES = PERIOD + 1;

/** `closes` is oldest first. Null with fewer than 15 of them. */
export function rsi(closes: readonly number[]): number | null {
  if (closes.length < RSI_PRICES) return null;
  let gain = 0;
  let loss = 0;
  for (let index = 1; index < closes.length; index++) {
    const change = closes[index] - closes[index - 1];
    // A plain average of the first 14 changes, then Wilder's smoothing.
    const keep = index <= PERIOD ? 1 : (PERIOD - 1) / PERIOD;
    gain = gain * keep + Math.max(change, 0) / PERIOD;
    loss = loss * keep + Math.max(-change, 0) / PERIOD;
  }
  // No movement at all is neither side.
  return gain + loss === 0 ? 50 : (100 * gain) / (gain + loss);
}

/** The latest stored days before `session` with no trading session missing up to it, oldest first. */
export function unbrokenDays(days: readonly Day[], session: string): Day[] {
  const run: Day[] = [];
  let next = session;
  for (const day of days.filter((item) => item.session_date < session).reverse()) {
    if ((previousSession(next)?.date ?? "") > day.session_date) break;
    run.unshift(day);
    next = day.session_date;
  }
  return run;
}

/**
 * Each priced stock's RSI: the earlier sessions' last prices, then the price on screen.
 * Prices from before a split are restated in today's shares.
 * A missing session, or a stored day without the stock's price, starts the run again, so no change spans two days.
 */
export function rsiBySymbol(
  days: readonly Day[],
  rows: readonly ScreenerRow[],
  session: string,
  splits: Splits["rows"],
): Map<string, number> {
  const earlier = unbrokenDays(days, session);
  const values = new Map<string, number>();
  for (const { symbol, price, older_bar } of rows) {
    if (price === null || older_bar) continue;
    const own = splits.filter((split) => split.symbol === symbol && split.ex_date <= session);
    let closes: number[] = [];
    for (const day of earlier) {
      const close = day.closes.get(symbol);
      if (close === undefined) closes = [];
      else {
        closes.push(own.reduce((value, split) =>
          split.ex_date > day.session_date ? (value * split.old_rate) / split.new_rate : value, close));
      }
    }
    const value = rsi([...closes, price]);
    if (value !== null) values.set(symbol, value);
  }
  return values;
}

/** The whole number shown, with the common name for a high or low reading. */
export function rsiText(value: number): string {
  const shown = Math.round(value);
  return `${shown}${shown > 70 ? " overbought" : shown < 30 ? " oversold" : ""}`;
}
