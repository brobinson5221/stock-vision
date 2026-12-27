// Stocks on more than one of the day's lists at once. It asks each list's own rules, so a stock
// counts only when that list would show it.
import type { ScreenerRow } from "../screener/browse";
import { againstSector } from "./againstSector.ts";
import type { Day } from "./backtest.ts";
import type { Baselines } from "./changes.ts";
import { findClosedGaps } from "./closedGaps.ts";
import type { PrivateSnapshot } from "./data";
import { findDayAfter } from "./dayAfter.ts";
import { findFinishes } from "./finishes.ts";
import { findGaps } from "./gaps.ts";
import { findHighs, type Extreme } from "./highs.ts";
import { findHourMoves, type HourBaseline } from "./hour.ts";
import type { Moves } from "./moves.ts";
import { findBreakouts, type OpeningRange } from "./openingRange.ts";
import { findReversals } from "./reversals.ts";
import { findClimbers } from "./steady.ts";
import { findRecoveries, type TodayHistory } from "./today.ts";

const TOP = 25;

export interface SignalInputs {
  rows: readonly ScreenerRow[];
  history: TodayHistory;
  baselines: Baselines | null | undefined;
  snapshot: PrivateSnapshot | null;
  /** The next four are null when they could not be read. */
  moves: Moves | null | undefined;
  range: OpeningRange | null;
  hour: HourBaseline | null;
  days: readonly Day[] | null;
}

export interface Signalled {
  row: ScreenerRow;
  signals: string[];
}

export type Signals = { reason: string } | { total: number; stocks: Signalled[]; missing: string[] };

export function findSignals(
  { rows, history, baselines, snapshot, moves, range, hour, days }: SignalInputs,
): Signals {
  if (!snapshot) return { reason: "No private snapshot has been published yet." };
  const bySymbol = new Map<string, string[]>();
  const missing: string[] = [];
  let checked = 0;
  const add = (symbol: string, signal: string) => {
    const found = bySymbol.get(symbol);
    if (found) found.push(signal);
    else bySymbol.set(symbol, [signal]);
  };
  const addAll = (items: readonly { row: ScreenerRow }[], signal: string) => {
    for (const { row } of items) add(row.symbol, signal);
  };
  /** A list that can't be worked out is named, so its absence never reads as "not on it". */
  const use = <T extends object>(name: string, result: T | { reason: string } | null, then: (found: T) => void) => {
    if (result === null || "reason" in result) missing.push(name);
    else {
      checked += 1;
      then(result);
    }
  };

  // Highs and lows go first: a new one already says the stock is near that end of its range.
  const high = new Set<string>();
  const low = new Set<string>();
  use("highs and lows", findHighs(rows, history, snapshot), ({ day, multi, sessions }) => {
    const ends = (items: Extreme[], longer: Extreme[], end: "high" | "low", seen: Set<string>) => {
      // A multi-session high is a day high too; it is named once, as the longer one.
      for (const { row } of longer) seen.add(row.symbol);
      for (const symbol of seen) add(symbol, `New ${sessions}-session ${end}`);
      for (const { row } of items) {
        if (!seen.has(row.symbol)) add(row.symbol, `New day ${end}`);
        seen.add(row.symbol);
      }
    };
    ends(day.high, multi.high, "high", high);
    ends(day.low, multi.low, "low", low);
  });
  use("strong and weak finishes", findFinishes(rows, history, snapshot), ({ strong, weak }) => {
    addAll(strong.stocks.filter(({ row }) => !high.has(row.symbol)), "Near the day’s high");
    addAll(weak.stocks.filter(({ row }) => !low.has(row.symbol)), "Near the day’s low");
  });
  use("biggest recoveries", findRecoveries(rows, history, snapshot), ({ stocks }) =>
    addAll(stocks, "Big climb from the day’s low"));
  use("steady climbers", findClimbers(rows, history, snapshot), ({ stocks }) => addAll(stocks, "Steady climber"));
  use("against its sector", againstSector(rows, baselines, snapshot), ({ up, down }) => {
    addAll(up.stocks, "Up while its sector is down");
    addAll(down.stocks, "Down while its sector is up");
  });
  use("morning reversals", findReversals(rows, baselines, snapshot), ({ up, down }) => {
    addAll(up.stocks, "Turned up since this morning");
    addAll(down.stocks, "Turned down since this morning");
  });
  const closed = findClosedGaps(rows, history, baselines, snapshot);
  const filled = new Set("reason" in closed ? [] : closed.stocks.map(({ symbol }) => symbol));
  if ("reason" in closed) missing.push("gaps closed");
  use("opening gaps", findGaps(rows, baselines, snapshot), ({ up, down }) => {
    // One gap is one signal, whether or not it has closed since.
    for (const { symbol } of up) add(symbol, filled.has(symbol) ? "Gapped up, then closed it" : "Gapped up");
    for (const { symbol } of down) add(symbol, filled.has(symbol) ? "Gapped down, then closed it" : "Gapped down");
  });
  use("past hour", hour && hour.latest === Date.parse(snapshot.cutoff) ? findHourMoves(rows, snapshot, hour) : null,
    ({ stocks }) => {
      for (const { symbol, move } of stocks) add(symbol, `Big move ${move > 0 ? "up" : "down"} in the past hour`);
    });
  use("first half-hour breakouts", range && findBreakouts(rows, snapshot, range), ({ above, below }) => {
    addAll(above.stocks, "Above the first half hour");
    addAll(below.stocks, "Below the first half hour");
  });
  use("day after", days && findDayAfter(rows, days, snapshot.session_date), ({ up, down }) => {
    addAll(up, "Big jump the session before");
    addAll(down, "Big drop the session before");
  });
  use("unusual 5-minute moves", moves?.cutoff === Date.parse(snapshot.cutoff) ? moves : null, ({ bySymbol: latest }) => {
    for (const { symbol } of rows) {
      const found = latest.get(symbol);
      if (found && found.unusual !== null) add(symbol, `Unusual 5-minute move ${found.move > 0 ? "up" : "down"}`);
    }
  });

  // An empty list must mean no stock is on two lists, never that they could not be checked.
  if (checked < 2) return { reason: "Too few lists can be worked out right now to compare them." };
  const stocks: Signalled[] = [];
  for (const row of rows) {
    const signals = bySymbol.get(row.symbol);
    if (signals && signals.length > 1) stocks.push({ row, signals });
  }
  stocks.sort((a, b) => b.signals.length - a.signals.length || a.row.symbol.localeCompare(b.row.symbol));
  return { total: stocks.length, stocks: stocks.slice(0, TOP), missing };
}
