// Dated marks for a stock's chart: the owner's notes and the alerts that went off. No React,
// so node can test it.
import type { JournalEntry } from "../screener/journal.ts";
import type { NoteDays } from "../screener/watchlist.ts";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

// Each kind of alert the log holds, in words. A new kind goes here, with its level's rule in
// readAlertLog; the chart's marks and the alert history then both show it.
const WORDS = {
  above: ({ level }: Alert) => `the price was ${usd.format(level!)} or higher.`,
  below: ({ level }: Alert) => `the price was ${usd.format(level!)} or lower.`,
  move: ({ level }: Alert) => `the price moved ${level}% or more in a day.`,
  unusual: ({ level }: Alert) => `the price moved at least ${level} times its usual day.`,
  up: ({ subject }: Alert) => `the ${subject} sector rose past your sector percent.`,
  down: ({ subject }: Alert) => `the ${subject} sector fell past your sector percent.`,
  filter: ({ filter }: Alert) => `it newly matched your saved filter "${filter}".`,
};

/** One delivered alert. `subject` is a ticker, or a sector for "up" and "down". */
export interface Alert {
  subject: string;
  side: keyof typeof WORDS;
  level: number | null;
  day: string;
  /** The saved filter's name, for "filter" only. */
  filter?: string;
}

export interface Mark {
  day: string;
  kind: "note" | "alert";
  text: string;
}

/** Null on anything unexpected, so the page says the alert marks are unavailable. */
export function readAlertLog(rows: unknown): Alert[] | null {
  if (!Array.isArray(rows)) return null;
  const alerts: Alert[] = [];
  for (const row of rows as Record<string, unknown>[]) {
    const { subject, side, level, day, filter } = row ?? {};
    const unlevelled = side === "up" || side === "down" || side === "filter";
    if (typeof subject !== "string" || typeof side !== "string" || !Object.hasOwn(WORDS, side) ||
      !(unlevelled ? level === null : typeof level === "number" && level > 0) ||
      (side === "filter" && typeof filter !== "string") ||
      typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) return null;
    const named = side === "filter" ? { filter: filter as string } : {};
    alerts.push({ subject, side: side as Alert["side"], level: level as number | null, day, ...named });
  }
  return alerts;
}

export const alertText = (alert: Alert): string => `Alert: ${WORDS[alert.side](alert)}`;

/** Everything dated about one stock, newest first. */
export function marksFor({ symbol, sector, journal, notes, noteDays, alerts }: {
  symbol: string;
  sector: string;
  journal: readonly JournalEntry[];
  notes: Readonly<Record<string, string>>;
  noteDays: NoteDays;
  alerts: readonly Alert[];
}): Mark[] {
  const marks: Mark[] = [];
  for (const entry of journal) {
    if (entry.symbol !== symbol) continue;
    marks.push({ day: entry.day, kind: "note", text: `You ${entry.liked ? "liked" : "disliked"} it: ${entry.why}` });
    if (entry.answered) marks.push({ day: entry.answered, kind: "note", text: `You looked back: ${entry.answer}` });
  }
  const dated = noteDays[symbol];
  if (dated && dated.note === notes[symbol]) {
    marks.push({ day: dated.day, kind: "note", text: `Watchlist note: ${dated.note}` });
  }
  for (const alert of alerts) {
    const wanted = alert.side === "up" || alert.side === "down" ? sector : symbol;
    if (alert.subject === wanted) marks.push({ day: alert.day, kind: "alert", text: alertText(alert) });
  }
  return marks.sort((a, b) => b.day.localeCompare(a.day));
}

/** The last session on or before a day, or -1 when the day is before them all. Oldest first. */
export function sessionAt(sessions: readonly string[], day: string): number {
  return sessions.filter((session) => session <= day).length - 1;
}
