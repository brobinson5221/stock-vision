import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import GroupInput, { GROUP_LIST_ID } from "./GroupInput";
import { menuSections } from "./menu";
import PasteTickers from "./PasteTickers";
import type { RowAction } from "./StockTable";
import TargetInput from "./TargetInput";
import { useStored } from "./useStored";
import {
  addToWatchlist, browserStorage, cleanGroups, groupNames, GROUPS_KEY, readWatchlist, removeFromWatchlist,
  cleanNotes, NOTES_KEY, saveWatchlist, setGroup, setNote, tidyGroupName, WATCHLIST_KEY, WATCHLIST_LIMIT,
  cleanTargets, setTarget, TARGETS_KEY,
  cleanDates, DATES_KEY, isDue, localDay, setDate,
  addDropped, cleanDropped, DROPPED_KEY,
  cleanNoteDays, NOTE_DAYS_KEY, setNoteDay,
} from "./watchlist";

/** An extra view button with a line explaining it, such as a sample change screen. */
export interface ExtraView {
  id: string;
  label: string;
  note: string;
  /** How many reminders wait there; the label says so too. */
  due?: number;
}

/** Keeps a typed group from looking like a built-in choice, or like another group. */
export function groupLabel(name: string, names: readonly string[]) {
  let label = name;
  while (/^(all groups|no group)$/i.test(label) || label !== name && names.includes(label)) label += " (your group)";
  return label;
}

/**
 * Watchlist state and controls for the screener.
 * Tickers stay in this browser's local storage; nothing here reaches a server. EmailWatchlist sends
 * them to private storage if the owner switches that on.
 * `known` lists the tickers the page can show; the count counts only those. Without it, the count is
 * the saved list's length. `hidden` tickers stay watched but are not counted.
 */
export function useWatchlist(known?: readonly string[], extraViews: readonly ExtraView[] = [], firstView = "all", hidden: ReadonlySet<string> = new Set()) {
  const [watchlist, setWatchlist] = useState(() => readWatchlist(browserStorage()));
  const [view, setView] = useState(firstView);
  const [saveFailed, setSaveFailed] = useState(false);
  const [groups, updateGroups, groupSaveFailed] = useStored(GROUPS_KEY, cleanGroups);
  const [notes, updateNotes, noteSaveFailed] = useStored(NOTES_KEY, cleanNotes);
  const [, updateNoteDays, noteDaySaveFailed] = useStored(NOTE_DAYS_KEY, cleanNoteDays);
  const [targets, updateTargets, targetSaveFailed] = useStored(TARGETS_KEY, cleanTargets);
  const [dates, updateDates, dateSaveFailed] = useStored(DATES_KEY, cleanDates);
  const [, updateDropped, droppedSaveFailed] = useStored(DROPPED_KEY, cleanDropped);
  const [picked, setPicked] = useState(""); // "", "none", or "g:<name>"
  const viewButton = useRef<HTMLButtonElement>(null);

  // Other tabs' changes arrive as storage events.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === WATCHLIST_KEY || event.key === null) setWatchlist(readWatchlist(browserStorage()));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const change = useCallback((next: string[]) => {
    setWatchlist(next);
    setSaveFailed(!saveWatchlist(browserStorage(), next));
  }, []);

  const watched = new Set(watchlist);
  const shown = (known ? known.filter((symbol) => watched.has(symbol)) : watchlist).filter((symbol) => !hidden.has(symbol)).length;

  const names = groupNames(groups, watchlist);
  // A group that lost its last stock falls back to all of them.
  const ungrouped = watchlist.some((symbol) => !groups[symbol]);
  const group = picked === "none" && ungrouped && names.length > 0 ||
    names.some((name) => picked === `g:${name}`) ? picked : "";
  if (group !== picked) setPicked(group);
  const grouped = useMemo(() => group === "" ? watchlist
    : watchlist.filter((symbol) => (groups[symbol] ? `g:${groups[symbol]}` : "none") === group),
  [watchlist, groups, group]);

  const today = localDay();
  const dueNow = watchlist.filter((symbol) => !hidden.has(symbol) && isDue(dates[symbol], today));
  const dueCount = known ? known.filter((symbol) => dueNow.includes(symbol)).length : dueNow.length;
  // Taken when the view or the day changes, so editing a date never moves the row being edited.
  const [due, setDue] = useState(() => ({ view, today, symbols: dueNow }));
  if (due.view !== view || due.today !== today) setDue({ view, today, symbols: dueNow });

  const sections = menuSections([
    { id: "all", label: "All stocks" },
    { id: "watchlist", label: `My watchlist (${shown}${dueCount > 0 ? `, ${dueCount} due` : ""})` },
    { id: "compare", label: "Compare" },
    ...extraViews,
  ]);
  const current = sections.find((section) => section.views.some(({ id }) => id === view));
  // Said on the section's button too, so a reminder is seen from the other sections.
  const sectionDue = (ids: readonly { id: string }[]) =>
    ids.reduce((sum, { id }) => sum + (id === "watchlist" ? dueCount : extraViews.find((extra) => extra.id === id)?.due ?? 0), 0);

  const toolbar: ReactNode = (<>
    <div className="menu-sections" role="group" aria-label="Sections">
      {sections.map((section) => {
        const count = sectionDue(section.views);
        return (
          <button key={section.label} type="button" aria-current={section === current ? "true" : undefined}
            onClick={() => { if (section !== current) setView(section.views[0].id); }}>
            {section.label}{count > 0 && ` (${count} due)`}
          </button>
        );
      })}
    </div>
    <div className="watchlist-bar" role="group" aria-label="Stocks to show">
      {/* A section with one view is that view; a second button would only repeat it. */}
      {current && current.views.length > 1 && current.views.map(({ id, label }) => (
        <button key={id} ref={id === "watchlist" ? viewButton : undefined} type="button" aria-pressed={view === id}
          onClick={() => setView(id)}>
          {label}
        </button>
      ))}
      {view === "watchlist" && <>
        {names.length > 0 && (
          <label className="group-filter">
            Group{" "}
            <select value={group} onChange={(event) => setPicked(event.target.value)}>
              <option value="">All groups</option>
              {names.map((name) => <option key={name} value={`g:${name}`}>{groupLabel(name, names)}</option>)}
              {ungrouped && <option value="none">No group</option>}
            </select>
          </label>
        )}
        <datalist id={GROUP_LIST_ID}>{names.map((name) => <option key={name} value={name} />)}</datalist>
      </>}
      {view === "watchlist" && <PasteTickers watchlist={watchlist} known={known ?? []} onAdd={change} />}
      {extraViews.map(({ id, note }) => view === id && note && <p key={id}>{note}</p>)}
      {view === "watchlist" && shown === 0 && (
        <p role="status">Your watchlist is empty. Choose All stocks and press Watch on a row to add it.</p>
      )}
      {view === "watchlist" && shown > 0 && (
        <>
          <p>Target prices stay in this browser and never notify you.</p>
          <p>A stock whose "Look again" date has arrived is listed first, marked Due.</p>
        </>
      )}
      {(saveFailed || groupSaveFailed || noteSaveFailed || targetSaveFailed || dateSaveFailed ||
        droppedSaveFailed || noteDaySaveFailed) && (
        <p role="alert">This browser wouldn't save your watchlist. It will reset when you reload.</p>
      )}
    </div>
  </>);

  const watchColumn: RowAction = {
    header: "Watchlist",
    render: ({ symbol, price }) => watched.has(symbol) ? (
      <button type="button" aria-label={`Remove ${symbol} from watchlist`}
        onClick={() => {
          change(removeFromWatchlist(watchlist, symbol));
          updateDropped((current) => addDropped(current, symbol, localDay(), price));
          updateGroups((current) => setGroup(current, symbol, ""));
          updateNotes((current) => setNote(current, symbol, ""));
          updateNoteDays((current) => setNoteDay(current, symbol, "", ""));
          updateTargets((current) => setTarget(current, symbol, undefined));
          updateDates((current) => setDate(current, symbol, ""));
        }}>
        Remove
      </button>
    ) : (
      <button type="button" aria-label={`Watch ${symbol}`}
        disabled={watchlist.length >= WATCHLIST_LIMIT}
        onClick={() => change(addToWatchlist(watchlist, symbol))}>
        Watch
      </button>
    ),
  };
  // Another tab may have removed the stock while its row was still on screen.
  const stillWatched = (symbol: string) => {
    const storage = browserStorage();
    return !storage || saveFailed || readWatchlist(storage).includes(symbol);
  };
  const noteColumn: RowAction = {
    header: "Note",
    about: "Your own note on the stock, kept only in this browser.",
    text: ({ symbol }) => notes[symbol] ?? "",
    render: ({ symbol }) => (
      <GroupInput note symbol={symbol} group={notes[symbol] ?? ""}
        onSave={(note) => {
          if (!stillWatched(symbol)) return;
          updateNotes((current) => setNote(current, symbol, note));
          updateNoteDays((current) => setNoteDay(current, symbol, localDay(), note));
        }} />
    ),
  };
  const groupColumn: RowAction = {
    header: "Group",
    about: "The group you put the stock in, kept only in this browser.",
    text: ({ symbol }) => groups[symbol] ?? "",
    render: ({ symbol }) => (
      <GroupInput symbol={symbol} group={groups[symbol] ?? ""}
        onSave={(name, next) => {
          // A row that leaves the shown group would take focus with it.
          const tidy = tidyGroupName(name);
          const key = tidy ? `g:${tidy}` : "none";
          // Which table controls survive depends on filters and paging, so leaving the table's focus
          // alone is never safe. Waits for Tab to finish moving focus before moving it again.
          if (group !== "" && key !== group && next !== "outside") {
            setTimeout(() => viewButton.current?.focus());
          }
          if (stillWatched(symbol)) updateGroups((current) => setGroup(current, symbol, name));
        }} />
    ),
  };

  const targetColumn: RowAction = {
    header: "Target price",
    about: "Your own target price, and how far the price is above or below it. Kept only in this browser; it never notifies you.",
    text: ({ symbol }) => String(targets[symbol] ?? ""),
    render: ({ symbol, price }) => (
      <TargetInput symbol={symbol} price={price} target={targets[symbol]}
        onSave={(target) => {
          if (stillWatched(symbol)) updateTargets((current) => setTarget(current, symbol, target));
        }} />
    ),
  };

  const dateColumn: RowAction = {
    header: "Look again",
    about: "The day you want to check the stock again; it is then listed first and marked Due. Kept only in this browser.",
    text: ({ symbol }) => dates[symbol] ?? "",
    render: ({ symbol }) => <>
      <GroupInput date symbol={symbol} group={dates[symbol] ?? ""}
        onSave={(day) => {
          if (stillWatched(symbol)) updateDates((current) => setDate(current, symbol, day));
        }} />
      {isDue(dates[symbol], today) && <strong> Due</strong>}
    </>,
  };

  return {
    watchlist, watched, view, toolbar, groups, showView: setView,
    /** The watched tickers to show, narrowed to the picked group. */
    grouped,
    /** Watched tickers to list first. */
    due: due.symbols,
    /** Changes when the table should go back to its first page. */
    resetKey: view === "watchlist" ? `watchlist:${group}` : view,
    rowActions: view === "watchlist" ? [targetColumn, dateColumn, groupColumn, noteColumn, watchColumn] : [watchColumn],
  };
}
