// The decision journal's form on a stock's page, and the view that asks about old entries.
import "./journal.css";
import { useEffect, useRef, useState } from "react";
import type { ScreenerRow } from "../screener/browse";
import { barNote } from "../screener/StockTable";
import {
  addEntry, answerEntry, ASK_AFTER_DAYS, askDay, entryId, hasRoom, isAsking, JOURNAL_TEXT_LIMIT, type JournalEntry,
} from "../screener/journal";
import { formatDay } from "./market";
import { Moved } from "./Moved";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export interface JournalStore {
  entries: JournalEntry[];
  /** Returns whether the browser kept it. */
  update: (change: (current: JournalEntry[]) => JournalEntry[]) => boolean;
  saveFailed: boolean;
  /** Answers typed and not saved, by entry. Held above the journal's view so nothing that replaces it loses them. */
  drafts: Record<string, string>;
  setDraft: (id: string, text: string) => void;
  /** The viewer's own day, YYYY-MM-DD. */
  today: string;
}

const NOT_SAVED = "This browser wouldn't save your journal. Copy what you wrote: it will be lost when you reload.";

export function JournalForm({ symbol, price, journal }: { symbol: string; price: number | null; journal: JournalStore }) {
  const [liked, setLiked] = useState<boolean>();
  const [why, setWhy] = useState("");
  const [note, setNote] = useState("");
  const status = useRef<HTMLParagraphElement>(null);
  const { today } = journal;
  const full = !hasRoom(journal.entries, symbol, today);
  return (
    <section className="journal" aria-label="Decision journal">
      <h4>Decision journal</h4>
      <p>
        Write why you like or dislike this stock, and the journal asks you about it {ASK_AFTER_DAYS} days later. Kept in
        this browser.
      </p>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (liked === undefined || !why.trim() || full) return;
        // Another tab may have filled the journal since this one last read it.
        let fits = true;
        const kept = journal.update((current) => {
          fits = hasRoom(current, symbol, today);
          return addEntry(current, { symbol, day: today, liked, why, price });
        });
        // Text that was not saved stays in the box, to copy or save again.
        if (kept && fits) {
          setWhy("");
          setLiked(undefined);
          // The button is disabled now and would drop focus.
          status.current?.focus();
        }
        setNote(kept && fits ? `Saved. You will be asked on ${formatDay(askDay(today))}.` : "");
      }}>
        <fieldset>
          <legend>Do you like it?</legend>
          {([["I like it", true], ["I don't like it", false]] as const).map(([label, value]) => (
            <label key={label}>
              <input type="radio" name="journal-liked" checked={liked === value} onChange={() => setLiked(value)} /> {label}
            </label>
          ))}
        </fieldset>
        <label>
          Why?
          <textarea rows={3} maxLength={JOURNAL_TEXT_LIMIT} value={why}
            onChange={(event) => { setWhy(event.target.value); setNote(""); }} />
        </label>
        <p>A second entry for this stock today replaces the first.</p>
        <button type="submit" disabled={liked === undefined || !why.trim() || full}>Save to journal</button>
      </form>
      <p ref={status} tabIndex={-1} role="status">{full ? "The journal is full, so nothing more can be added." : note}</p>
      {journal.saveFailed && <p role="alert">{NOT_SAVED}</p>}
    </section>
  );
}

function Entry({ entry, stock, onOpen }: { entry: JournalEntry; stock: ScreenerRow | undefined; onOpen: (symbol: string, within: string) => void }) {
  const now = stock?.price ?? null;
  return (
    <>
      <h4>
        {stock ? <button type="button" data-symbol={entry.symbol} onClick={() => onOpen(entry.symbol, `[data-entry="${entryId(entry)}"]`)}>{entry.symbol}</button>
          : entry.symbol}{" "}
        · {entry.liked ? "Liked" : "Disliked"} on {formatDay(entry.day)}
      </h4>
      <p className="journal-text">{entry.why}</p>
      <p>
        {entry.price === null ? "No price then." : `Price then ${usd.format(entry.price)}.`}{" "}
        {now === null ? "No price now." : <>Price now {usd.format(now)}{barNote(stock!)}.</>}
        {now !== null && entry.price !== null && <> <Moved percent={(now - entry.price) / entry.price * 100} /></>}
      </p>
    </>
  );
}

function Question({ entry, answer, onChange, onAnswer }: {
  entry: JournalEntry;
  answer: string;
  onChange: (answer: string) => void;
  onAnswer: (answer: string) => void;
}) {
  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      if (answer.trim()) onAnswer(answer);
    }}>
      <label>
        Do you still think so about {entry.symbol}? What happened?
        <textarea rows={3} maxLength={JOURNAL_TEXT_LIMIT} value={answer} onChange={(event) => onChange(event.target.value)} />
      </label>
      <button type="submit" disabled={!answer.trim()}>Save answer about {entry.symbol}</button>
    </form>
  );
}

export function JournalPanel({ rows, journal, onOpen }: {
  rows: readonly ScreenerRow[];
  journal: JournalStore;
  onOpen: (symbol: string, within: string) => void;
}) {
  const { today } = journal;
  const heading = useRef<HTMLHeadingElement>(null);
  const [note, setNote] = useState("");
  const stocks = new Map(rows.map((row) => [row.symbol, row]));
  const newest = [...journal.entries].sort((a, b) => b.day.localeCompare(a.day) || a.symbol.localeCompare(b.symbol));
  const asking = newest.filter((entry) => isAsking(entry, today)).reverse();
  const others = newest.filter((entry) => !isAsking(entry, today));
  // Another tab can answer or remove the question being typed in, which would take focus with it.
  const count = useRef(asking.length);
  useEffect(() => {
    if (asking.length < count.current && document.activeElement === document.body) heading.current?.focus();
    count.current = asking.length;
  }, [asking.length]);
  return (
    <div className="journal">
      <h3 ref={heading} tabIndex={-1}>Decision journal</h3>
      <p>
        To write an entry, choose a stock's symbol in any list. {ASK_AFTER_DAYS} days later it is asked about here. Nothing
        notifies you, and entries stay in this browser. "Backup" saves a copy.
      </p>
      <p role="status">{note}</p>
      {journal.saveFailed && <p role="alert">{NOT_SAVED}</p>}
      {journal.entries.length === 0 && <p>No entries yet.</p>}
      {asking.length > 0 && <section aria-label="To answer">
        <h3>To answer ({asking.length})</h3>
        <ul>
          {asking.map((entry) => (
            <li key={entryId(entry)} data-entry={entryId(entry)}>
              <Entry entry={entry} stock={stocks.get(entry.symbol)} onOpen={onOpen} />
              <Question entry={entry} answer={journal.drafts[entryId(entry)] ?? ""}
                onChange={(text) => journal.setDraft(entryId(entry), text)}
                onAnswer={(answer) => {
                  let taken = false;
                  const kept = journal.update((current) => {
                    taken = current.some((other) => entryId(other) === entryId(entry) && other.answered !== undefined);
                    return answerEntry(current, entryId(entry), answer, today);
                  });
                  if (!taken) journal.setDraft(entryId(entry), "");
                  setNote(taken ? `${entry.symbol} was already answered in another tab. Your words are kept below.`
                    : kept ? `Answer about ${entry.symbol} saved.` : "");
                  // The question leaves the list and would take focus with it.
                  heading.current?.focus();
                }} />
            </li>
          ))}
        </ul>
      </section>}
      {others.length > 0 && <section aria-label="Entries">
        <h3>Entries</h3>
        <ul>
          {others.map((entry) => (
            <li key={entryId(entry)} data-entry={entryId(entry)}>
              <Entry entry={entry} stock={stocks.get(entry.symbol)} onOpen={onOpen} />
              {entry.answered
                ? <p className="journal-text">Your answer on {formatDay(entry.answered)}: {entry.answer}</p>
                : <p>You will be asked on {formatDay(askDay(entry.day))}.</p>}
              {entry.answered && journal.drafts[entryId(entry)]?.trim() && (
                <p className="journal-text">
                  Not saved, because this was answered first. Your words: {journal.drafts[entryId(entry)]}
                </p>
              )}
            </li>
          ))}
        </ul>
      </section>}
    </div>
  );
}
