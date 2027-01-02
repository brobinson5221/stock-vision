import "./journal.css";
import type { ReactNode } from "react";
import type { ScreenerRow } from "../screener/browse";
import { percent } from "../screener/format";
import type { JournalEntry } from "../screener/journal";
import { useStored } from "../screener/useStored";
import { score } from "./guesses";
import { formatDay } from "./market";
import type { Splits } from "./splits";
import { useSettledGuesses } from "./useSettledGuesses";
import {
  cleanOpened, firstRecord, journalCalls, markId, mostOpened, OPENED_KEY, pickCalls, yearFrom, yearPicks, type Marks,
} from "./year";

type Open = (symbol: string, within: string) => void;

/** A stock that has left the list has no page to open. */
function StockName({ symbol, listed, within, onOpen }: { symbol: string; listed: ReadonlySet<string>; within: string; onOpen: Open }) {
  return listed.has(symbol)
    ? <button type="button" data-symbol={symbol} onClick={() => onOpen(symbol, within)}>{symbol}</button>
    : <>{symbol}</>;
}

function Calls({ title, empty, children }: { title: string; empty: string; children: ReactNode[] }) {
  return (
    <>
      <h4>{title}</h4>
      {children.length ? <ul>{children}</ul> : <p>{empty}</p>}
    </>
  );
}

/** Replaces the main table with the stocks opened most and the best and worst calls of the past 12 months. */
export default function YearPanel({ rows, entries, marks, splits, today, now, cutoff, saveFailed, onOpen }: {
  rows: readonly ScreenerRow[];
  entries: readonly JournalEntry[];
  marks: Marks;
  splits: Splits | null | undefined;
  today: string;
  now: number;
  cutoff: string | undefined;
  saveFailed: boolean;
  onOpen: Open;
}) {
  const [opened] = useStored(OPENED_KEY, cleanOpened);
  const { guesses, failed, waiting, needsSplits } = useSettledGuesses(rows, splits, now, cutoff);
  const listed = new Set(rows.map((row) => row.symbol));
  const first = firstRecord(opened, entries, guesses, today);
  const from = yearFrom(today);
  const days = first ? Math.round((Date.parse(today) - Date.parse(first)) / 86_400_000) + 1 : 0;
  const most = mostOpened(opened, today);
  const journal = journalCalls(entries, marks, today);
  const picks = yearPicks(guesses, today);
  const { right, counted } = score(picks);
  const moved = pickCalls(picks);
  const stock = (symbol: string, within: string) => <StockName symbol={symbol} listed={listed} within={within} onOpen={onOpen} />;

  return (
    <section className="journal" aria-labelledby="year-heading">
      <h3 id="year-heading">Year in review</h3>
      <p>
        The past 12 months, from {formatDay(from)} to today, from what this browser kept. Nothing here is advice.
      </p>
      <p>
        <strong>
          {!first ? "Nothing to review yet."
            : days >= 358 ? "The records reach back the whole 12 months."
            : `This is not a full year yet: it covers ${days} ${days === 1 ? "day" : "days"}, since ${formatDay(first)}.`}
        </strong>{" "}
        Open a stock’s page, write in the journal or make an up-or-down pick, and it is counted here.
      </p>
      {saveFailed && <p role="alert">This browser wouldn't save these records.</p>}

      <section aria-label="Opened most">
        <h4>Stocks you opened most</h4>
        <p>Counted as days on which you opened the stock’s page, since this view was added.</p>
        {most.length ? <ol>
          {most.map(({ symbol, days: count }) => (
            <li key={symbol}>
              {stock(symbol, '[aria-label="Opened most"]')} · {count} {count === 1 ? "day" : "days"}
            </li>
          ))}
        </ol> : <p>No stock pages opened yet.</p>}
      </section>

      <section aria-label="Journal calls">
        <p>
          A journal call went your way if you liked a stock that then rose, or disliked one that fell. It is measured
          from the price when you wrote to the last one checked, adjusted for stock splits but not dividends.
          {journal.unchecked > 0 && ` ${journal.unchecked} of ${journal.total} ${journal.total === 1 ? "entry" : "entries"} could not be checked yet or in time, and ${journal.unchecked === 1 ? "is" : "are"} not ranked.`}
        </p>
        {([["Best journal calls", journal.best, "No journal call has gone your way yet."],
          ["Worst journal calls", journal.worst, "No journal call has gone against you yet."]] as const).map(
          ([title, calls, empty]) => (
            <Calls key={title} title={title} empty={empty}>
              {calls.map(({ entry, mark }) => (
                <li key={markId(entry)}>
                  {stock(entry.symbol, '[aria-label="Journal calls"]')} · {entry.liked ? "Liked" : "Disliked"} on{" "}
                  {formatDay(entry.day)}, moved {percent.format(mark.move)} by {formatDay(mark.day)}
                  <p className="journal-text">{entry.why}</p>
                </li>
              ))}
            </Calls>
          ))}
      </section>

      <section aria-label="Up or down picks">
        <p>
          {counted ? `Up-or-down picks: right ${right} of ${counted} (${Math.round(100 * right / counted)}%).`
            : "No up-or-down pick has been scored yet."}
        </p>
        {needsSplits && <p role="status">Waiting picks are scored once a current stock split list is available.</p>}
        {failed && waiting && <p role="status">Closing prices are unavailable right now.</p>}
        {([["Best picks", moved.best, "No right pick yet."], ["Worst picks", moved.worst, "No wrong pick yet."]] as const).map(
          ([title, calls, empty]) => (
            <Calls key={title} title={title} empty={empty}>
              {calls.map(({ symbol, date, up, change }) => (
                <li key={`${symbol} ${date}`}>
                  {stock(symbol, '[aria-label="Up or down picks"]')} · picked {up ? "up" : "down"} for {formatDay(date)}, moved{" "}
                  {percent.format(change)}
                </li>
              ))}
            </Calls>
          ))}
      </section>
    </section>
  );
}
