// Every note, journal entry and research answer the owner wrote, as one searchable list.
import type { JournalEntry } from "./journal.ts";
import { RESEARCH_QUESTIONS, type Groups, type NoteDays, type Research } from "./watchlist.ts";

export interface Written {
  id: string;
  symbol: string;
  /** Where it was written, such as "Watchlist note" or a research question. */
  label: string;
  text: string;
  /** YYYY-MM-DD, where a day is saved. */
  day?: string;
}

/** By ticker; within one, the note, then journal entries newest first, then research answers. */
export function allNotes(
  notes: Groups, noteDays: NoteDays, journal: readonly JournalEntry[], research: Research,
): Written[] {
  const written: Written[] = Object.entries(notes).map(([symbol, text]) => ({
    id: `note|${symbol}`, symbol, label: "Watchlist note", text,
    // A day left over from another note never dates this one.
    ...(noteDays[symbol]?.note === text ? { day: noteDays[symbol].day } : {}),
  }));
  for (const { symbol, day, liked, why, answer, answered } of [...journal].sort((a, b) => b.day.localeCompare(a.day))) {
    written.push({
      id: `journal|${symbol}|${day}`, symbol, label: `Journal: ${liked ? "liked" : "disliked"}`, text: why, day,
    });
    if (answer) written.push({ id: `answer|${symbol}|${day}`, symbol, label: "Journal answer", text: answer, day: answered });
  }
  for (const [question, label] of RESEARCH_QUESTIONS) {
    for (const [key, text] of Object.entries(research)) {
      const [symbol, id] = key.split("|");
      if (id === question) written.push({ id: `research|${key}`, symbol, label, text });
    }
  }
  // A stable sort keeps the order above within a ticker.
  return written.sort((a, b) => a.symbol.localeCompare(b.symbol));
}

/** Every typed word must be in the ticker, company name, label or text, whatever the case. */
export function searchNotes(written: readonly Written[], query: string, names: ReadonlyMap<string, string>): Written[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return written.filter(({ symbol, label, text }) => {
    const all = `${symbol} ${names.get(symbol) ?? ""} ${label} ${text}`.toLowerCase();
    return words.every((word) => all.includes(word));
  });
}
