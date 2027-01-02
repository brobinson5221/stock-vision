// "My notes": every watchlist note, journal entry and research answer, with a search box.
import { useState } from "react";
import type { ScreenerRow } from "../screener/browse";
import type { JournalEntry } from "../screener/journal";
import { allNotes, searchNotes } from "../screener/notes";
import { useStored } from "../screener/useStored";
import {
  cleanNoteDays, cleanNotes, cleanResearch, NOTE_DAYS_KEY, NOTES_KEY, RESEARCH_KEY,
} from "../screener/watchlist";
import { formatDay } from "./market";

export default function NotesPanel({ rows, journal, onOpen }: {
  /** Every stock, hidden ones too: these are the owner's own words. */
  rows: readonly ScreenerRow[];
  journal: readonly JournalEntry[];
  onOpen: (symbol: string, within: string) => void;
}) {
  const [notes] = useStored(NOTES_KEY, cleanNotes);
  const [noteDays] = useStored(NOTE_DAYS_KEY, cleanNoteDays);
  const [research] = useStored(RESEARCH_KEY, cleanResearch);
  const [query, setQuery] = useState("");
  const names = new Map(rows.map((row) => [row.symbol, row.name]));
  const written = allNotes(notes, noteDays, journal, research);
  const shown = searchNotes(written, query, names);
  return (
    <section className="my-notes" aria-labelledby="my-notes-heading">
      <h3 id="my-notes-heading">All my notes</h3>
      <p>Your watchlist notes, journal entries and research answers, kept only in this browser. "Backup" saves a copy.</p>
      {written.length === 0 ? <p role="status">Nothing written yet.</p> : <>
        <label>
          Search notes{" "}
          <input type="search" maxLength={100} value={query} placeholder="Ticker, company or words"
            onChange={(event) => setQuery(event.target.value)} />
        </label>
        <p role="status">
          {query.trim() ? `${shown.length} of ${written.length} match.` : `${written.length} in all.`}
        </p>
        <ul>
          {shown.map((item) => (
            <li key={item.id}>
              {names.has(item.symbol)
                ? <button type="button" className="symbol-link" data-symbol={item.symbol}
                  onClick={() => onOpen(item.symbol, `[data-note="${item.id}"]`)}>{item.symbol}</button>
                : <strong>{item.symbol}</strong>}
              <span data-note={item.id}> {item.label}{item.day ? `, ${formatDay(item.day)}` : ""}</span>
              <p className="journal-text">{item.text}</p>
            </li>
          ))}
        </ul>
      </>}
    </section>
  );
}
