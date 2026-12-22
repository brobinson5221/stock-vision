import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import GroupInput, { GROUP_LIST_ID } from "./GroupInput";
import type { RowAction } from "./StockTable";
import { useStored } from "./useStored";
import {
  addToWatchlist, browserStorage, cleanGroups, groupNames, GROUPS_KEY, readWatchlist, removeFromWatchlist,
  saveWatchlist, setGroup, tidyGroupName, WATCHLIST_KEY, WATCHLIST_LIMIT,
} from "./watchlist";

/** An extra view button with a line explaining it, such as a sample change screen. */
export interface ExtraView {
  id: string;
  label: string;
  note: string;
}

/** Keeps a typed group from looking like a built-in choice, or like another group. */
function groupLabel(name: string, names: readonly string[]) {
  let label = name;
  while (/^(all groups|no group)$/i.test(label) || label !== name && names.includes(label)) label += " (your group)";
  return label;
}

/**
 * Watchlist state and controls shared by the public and private screeners.
 * Tickers stay in this browser's local storage; nothing here reaches a server.
 * `known` lists the tickers the page can show; the count counts only those. Without it, the count is
 * the saved list's length.
 */
export function useWatchlist(known?: readonly string[], extraViews: readonly ExtraView[] = []) {
  const [watchlist, setWatchlist] = useState(() => readWatchlist(browserStorage()));
  const [view, setView] = useState("all");
  const [saveFailed, setSaveFailed] = useState(false);
  const [groups, updateGroups, groupSaveFailed] = useStored(GROUPS_KEY, cleanGroups);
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
  const shown = known ? known.filter((symbol) => watched.has(symbol)).length : watchlist.length;

  const names = groupNames(groups, watchlist);
  // A group that lost its last stock falls back to all of them.
  const ungrouped = watchlist.some((symbol) => !groups[symbol]);
  const group = picked === "none" && ungrouped && names.length > 0 ||
    names.some((name) => picked === `g:${name}`) ? picked : "";
  if (group !== picked) setPicked(group);
  const grouped = useMemo(() => group === "" ? watchlist
    : watchlist.filter((symbol) => (groups[symbol] ? `g:${groups[symbol]}` : "none") === group),
  [watchlist, groups, group]);

  const toolbar: ReactNode = (
    <div className="watchlist-bar" role="group" aria-label="Stocks to show">
      <button type="button" aria-pressed={view === "all"} onClick={() => setView("all")}>
        All stocks
      </button>
      <button ref={viewButton} type="button" aria-pressed={view === "watchlist"} onClick={() => setView("watchlist")}>
        My watchlist ({shown})
      </button>
      <button type="button" aria-pressed={view === "compare"} onClick={() => setView("compare")}>
        Compare
      </button>
      {extraViews.map(({ id, label }) => (
        <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>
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
      {extraViews.map(({ id, note }) => view === id && note && <p key={id}>{note}</p>)}
      {view === "watchlist" && shown === 0 && (
        <p role="status">Your watchlist is empty. Choose All stocks and press Watch on a row to add it.</p>
      )}
      {(saveFailed || groupSaveFailed) && (
        <p role="alert">This browser wouldn't save your watchlist. It will reset when you reload.</p>
      )}
    </div>
  );

  const watchColumn: RowAction = {
    header: "Watchlist",
    render: ({ symbol }) => watched.has(symbol) ? (
      <button type="button" aria-label={`Remove ${symbol} from watchlist`}
        onClick={() => {
          change(removeFromWatchlist(watchlist, symbol));
          updateGroups((current) => setGroup(current, symbol, ""));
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
  const groupColumn: RowAction = {
    header: "Group",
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
          // Another tab may have removed the stock while this row was still on screen.
          const storage = browserStorage();
          if (storage && !saveFailed && !readWatchlist(storage).includes(symbol)) return;
          updateGroups((current) => setGroup(current, symbol, name));
        }} />
    ),
  };

  return {
    watchlist, watched, view, toolbar,
    /** The watched tickers to show, narrowed to the picked group. */
    grouped,
    /** Changes when the table should go back to its first page. */
    resetKey: view === "watchlist" ? `watchlist:${group}` : view,
    rowActions: view === "watchlist" ? [groupColumn, watchColumn] : [watchColumn],
  };
}
