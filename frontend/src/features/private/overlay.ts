// Several stocks' stored daily prices as percent change from one shared session. No React, so node can test it.
import type { Day } from "./backtest";

export interface Overlay {
  /** Session dates, oldest first; the first is where every line starts at 0. */
  sessions: string[];
  lines: {
    symbol: string;
    start: number;
    latest: number;
    /** Percent from the start; null where that session has no price. */
    changes: (number | null)[];
  }[];
  /** Picked stocks with no stored price at all. */
  missing: string[];
}

/** `days` is oldest first, as readDailyCloses returns it. */
export function overlay(days: readonly Day[], symbols: readonly string[]): Overlay | { reason: string } {
  const picked = [...new Set(symbols)];
  const stored = picked.filter((symbol) => days.some((day) => day.closes.has(symbol)));
  const missing = picked.filter((symbol) => !stored.includes(symbol));
  const from = stored.length ? days.findIndex((day) => stored.every((symbol) => day.closes.has(symbol))) : -1;
  const shown = from < 0 ? [] : days.slice(from);
  if (shown.length < 2) {
    return { reason: "Not enough history yet. The chart needs two stored sessions, starting with one that has every picked stock." };
  }
  return {
    sessions: shown.map((day) => day.session_date),
    missing,
    lines: stored.map((symbol) => {
      const start = shown[0].closes.get(symbol)!;
      const closes = shown.map((day) => day.closes.get(symbol));
      return {
        symbol,
        start,
        latest: closes.filter((close) => close !== undefined).slice(-1)[0],
        changes: closes.map((close) => (close === undefined ? null : (close / start - 1) * 100)),
      };
    }),
  };
}
