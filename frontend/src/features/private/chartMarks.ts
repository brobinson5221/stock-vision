// Dated marks for a stock's chart: the owner's notes. No React, so node can test it.
import type { JournalEntry } from "../screener/journal.ts";
import type { NoteDays } from "../screener/watchlist.ts";

export interface Mark {
  day: string;
  text: string;
}

/** Everything dated about one stock, newest first. */
export function marksFor({ symbol, journal, notes, noteDays }: {
  symbol: string;
  journal: readonly JournalEntry[];
  notes: Readonly<Record<string, string>>;
  noteDays: NoteDays;
}): Mark[] {
  const marks: Mark[] = [];
  for (const entry of journal) {
    if (entry.symbol !== symbol) continue;
    marks.push({ day: entry.day, text: `You ${entry.liked ? "liked" : "disliked"} it: ${entry.why}` });
    if (entry.answered) marks.push({ day: entry.answered, text: `You looked back: ${entry.answer}` });
  }
  const dated = noteDays[symbol];
  if (dated && dated.note === notes[symbol]) {
    marks.push({ day: dated.day, text: `Watchlist note: ${dated.note}` });
  }
  return marks.sort((a, b) => b.day.localeCompare(a.day));
}

/** The last session on or before a day, or -1 when the day is before them all. Oldest first. */
export function sessionAt(sessions: readonly string[], day: string): number {
  return sessions.filter((session) => session <= day).length - 1;
}
