// Validates the stored earnings window and picks the week to show.
import type { ScreenerRow } from "../screener/browse";

export interface Earnings {
  from: string;
  to: string;
  fetched_at: string;
  rows: { symbol: string; date: string; hour: string }[];
}

export interface Report {
  symbol: string;
  name: string;
  sector: string;
  date: string;
  when: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const WHEN: Record<string, string> = {
  bmo: "Before the open", amc: "After the close", dmh: "During market hours", "": "Time not given",
};

/** Null for no stored row, undefined for anything unexpected. */
export function readEarnings(value: unknown): Earnings | null | undefined {
  if (value === null) return null;
  const record = (item: unknown) => (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
  const { from_date, to_date, rows, fetched_at } = record(value);
  const date = (item: unknown): item is string => typeof item === "string" && DATE.test(item);
  if (!date(from_date) || !date(to_date) || typeof fetched_at !== "string" ||
    !Number.isFinite(Date.parse(fetched_at)) || !Array.isArray(rows)) return undefined;
  const valid = rows.every((item: unknown) => {
    const row = record(item);
    return typeof row.symbol === "string" && date(row.date) && typeof row.hour === "string" && Object.hasOwn(WHEN, row.hour);
  });
  return valid ? { from: from_date, to: to_date, fetched_at, rows: rows as Earnings["rows"] } : undefined;
}

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Monday to Sunday holding today (an Eastern date); on a weekend, the week ahead. */
export function weekOf(today: string): { first: string; last: string } {
  const day = new Date(`${today}T12:00:00Z`).getUTCDay();
  const first = addDays(today, day === 0 ? 1 : day === 6 ? 2 : 1 - day);
  return { first, last: addDays(first, 6) };
}

/** The week's reports by date then symbol, or null when the stored window does not cover the week. */
export function reportsFor(earnings: Earnings, today: string, stocks: readonly ScreenerRow[]): Report[] | null {
  const { first, last } = weekOf(today);
  if (first < earnings.from || last > earnings.to) return null;
  const known = new Map(stocks.map((stock) => [stock.symbol, stock]));
  return earnings.rows
    .filter((row) => row.date >= first && row.date <= last)
    .map(({ symbol, date, hour }) => ({
      symbol, date, when: WHEN[hour], name: known.get(symbol)?.name ?? symbol, sector: known.get(symbol)?.sector ?? "",
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.symbol.localeCompare(b.symbol));
}
