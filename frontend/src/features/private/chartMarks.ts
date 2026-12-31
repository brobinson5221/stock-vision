// Dated marks for a stock's chart: the owner's notes and the alerts that went off. No React,
// so node can test it.
import type { JournalEntry } from "../screener/journal.ts";
import type { NoteDays } from "../screener/watchlist.ts";

const SIDES = ["above", "below", "move", "unusual", "up", "down"] as const;

/** One delivered alert. `subject` is a ticker, or a sector for "up" and "down". */
export interface Alert {
  subject: string;
  side: (typeof SIDES)[number];
  level: number | null;
  day: string;
}

export interface Mark {
  day: string;
  kind: "note" | "alert";
  text: string;
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** Null on anything unexpected, so the page says the alert marks are unavailable. */
export function readAlertLog(rows: unknown): Alert[] | null {
  if (!Array.isArray(rows)) return null;
  const alerts: Alert[] = [];
  for (const row of rows as Record<string, unknown>[]) {
    const { subject, side, level, day } = row ?? {};
    const sector = side === "up" || side === "down";
    if (typeof subject !== "string" || !SIDES.includes(side as Alert["side"]) ||
      !(sector ? level === null : typeof level === "number" && level > 0) ||
      typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) return null;
    alerts.push({ subject, side: side as Alert["side"], level: level as number | null, day });
  }
  return alerts;
}

function alertText({ subject, side, level }: Alert): string {
  if (side === "up" || side === "down") {
    return `Alert: the ${subject} sector ${side === "up" ? "rose" : "fell"} past your sector percent.`;
  }
  if (side === "move") return `Alert: the price moved ${level}% or more in a day.`;
  if (side === "unusual") return `Alert: the price moved at least ${level} times its usual day.`;
  return `Alert: the price was ${usd.format(level!)} or ${side === "above" ? "higher" : "lower"}.`;
}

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
