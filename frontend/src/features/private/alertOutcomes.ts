// What a stock, or a sector, did after an alert went off. Each move is measured from the last
// price collected on the alert's day, because the price at the alert itself is not logged.
// No React, so node can test it.
import type { ScreenerRow } from "../screener/browse.ts";
import type { Day } from "./backtest";
import type { Alert } from "./chartMarks.ts";
import { addDays, sessionOn } from "./market.ts";
import type { Splits } from "./splits.ts";

/** "waiting": that session has not ended. "none": a price it needs is not stored. */
export type After = { percent: number; on: string } | "waiting" | "none";

export interface Outcome {
  alert: Alert;
  /** One session and five sessions after the alert's day, and the latest finished session. */
  next: After;
  fifth: After;
  latest: After;
}

/** The date `count` NYSE sessions after a day; undefined past the calendar's years. */
export function sessionAfter(day: string, count: number): string | undefined {
  let date = day;
  for (let found = 0, step = 0; step < count * 2 + 15; step += 1) {
    date = addDays(date, 1);
    const session = sessionOn(date);
    if (session === "unavailable") return undefined;
    if (session && ++found === count) return date;
  }
  return undefined;
}

const ended = (date: string, now: number) => {
  const session = sessionOn(date);
  // Past the calendar's years, a stored day is taken as over once the date is.
  return session === "unavailable" ? now >= Date.parse(`${date}T23:59:59Z`) : session !== null && session.close <= now;
};

/** One stock's percent move between two stored days, restated across a split between them. */
function move(symbol: string, from: Day, to: Day, splits: Splits | null | undefined): number | undefined {
  const before = from.closes.get(symbol);
  const after = to.closes.get(symbol);
  if (before === undefined || after === undefined) return undefined;
  let factor = 1;
  for (const split of splits?.rows ?? []) {
    if (split.symbol === symbol && split.ex_date > from.session_date && split.ex_date <= to.session_date) {
      factor *= split.new_rate / split.old_rate;
    }
  }
  return ((after * factor) / before - 1) * 100;
}

/** A sector's middle stock, and nothing when fewer than half of its stocks have both prices. */
function sectorMove(members: readonly string[], from: Day, to: Day, splits: Splits | null | undefined) {
  const moves = members.flatMap((symbol) => move(symbol, from, to, splits) ?? []).sort((a, b) => a - b);
  if (!moves.length || moves.length * 2 < members.length) return undefined;
  const middle = Math.floor(moves.length / 2);
  return moves.length % 2 ? moves[middle] : (moves[middle - 1] + moves[middle]) / 2;
}

export function outcomes({ alerts, days, rows, splits, now }: {
  alerts: readonly Alert[];
  days: readonly Day[];
  rows: readonly Pick<ScreenerRow, "symbol" | "sector">[];
  splits: Splits | null | undefined;
  now: number;
}): Outcome[] {
  const stored = new Map(days.map((day) => [day.session_date, day]));
  const last = days.filter((day) => ended(day.session_date, now)).map((day) => day.session_date).sort().at(-1);
  return alerts.map((alert) => {
    const sector = alert.side === "up" || alert.side === "down";
    const members = sector ? rows.filter((row) => row.sector === alert.subject).map((row) => row.symbol) : [];
    const at = (date: string | undefined): After => {
      if (date === undefined) return "none";
      if (!ended(date, now)) return "waiting";
      const from = stored.get(alert.day);
      const to = stored.get(date);
      if (!from || !to) return "none";
      const percent = sector
        ? sectorMove(members, from, to, splits)
        : move(alert.subject, from, to, splits);
      return percent === undefined ? "none" : { percent: Math.round(percent * 100) / 100, on: date };
    };
    return {
      alert,
      next: at(sessionAfter(alert.day, 1)),
      fifth: at(sessionAfter(alert.day, 5)),
      latest: last !== undefined && last > alert.day ? at(last) : "waiting",
    };
  });
}
