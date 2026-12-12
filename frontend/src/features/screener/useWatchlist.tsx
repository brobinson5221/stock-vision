import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { RowAction } from "./StockTable";
import {
  addToWatchlist, browserStorage, readWatchlist, removeFromWatchlist, saveWatchlist, WATCHLIST_KEY, WATCHLIST_LIMIT,
} from "./watchlist";

/** An extra view button with a line explaining it, such as a sample change screen. */
export interface ExtraView {
  id: string;
  label: string;
  note: string;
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

  const toolbar: ReactNode = (
    <div className="watchlist-bar" role="group" aria-label="Stocks to show">
      <button type="button" aria-pressed={view === "all"} onClick={() => setView("all")}>
        All stocks
      </button>
      <button type="button" aria-pressed={view === "watchlist"} onClick={() => setView("watchlist")}>
        My watchlist ({shown})
      </button>
      {extraViews.map(({ id, label }) => (
        <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>
          {label}
        </button>
      ))}
      {extraViews.map(({ id, note }) => view === id && <p key={id}>{note}</p>)}
      {view === "watchlist" && shown === 0 && (
        <p role="status">Your watchlist is empty. Choose All stocks and press Watch on a row to add it.</p>
      )}
      {saveFailed && (
        <p role="alert">This browser wouldn't save your watchlist. It will reset when you reload.</p>
      )}
    </div>
  );

  const rowAction: RowAction = {
    header: "Watchlist",
    render: ({ symbol }) => watched.has(symbol) ? (
      <button type="button" aria-label={`Remove ${symbol} from watchlist`}
        onClick={() => change(removeFromWatchlist(watchlist, symbol))}>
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

  return { watchlist, watched, view, toolbar, rowAction };
}
