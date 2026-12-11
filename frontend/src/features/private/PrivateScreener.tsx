import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { browseRows } from "../screener/browse";
import Screener, { type FetchPage } from "../screener/Screener";
import { supabase } from "./client";
import { buildPrivateData, type PrivateData } from "./data";
import { describeFreshness, easternDate, formatDay, formatTime } from "./market";
import {
  addToWatchlist, readWatchlist, removeFromWatchlist, saveWatchlist, WATCHLIST_KEY, WATCHLIST_LIMIT,
} from "./watchlist";

const RELOAD_MS = 60_000;
const CLOCK_MS = 30_000;

async function loadPrivateData(): Promise<PrivateData> {
  const [snapshot, reference, days] = await Promise.all([
    supabase.from("latest_private_snapshot").select(
      "session_date, session_open, session_close, cutoff, symbol_count, fresh, missing, published_at, rows",
    ).maybeSingle(),
    supabase.from("private_reference").select("symbol, name, sector"),
    supabase.from("private_collector_days").select("session_date, status"),
  ]);
  for (const result of [snapshot, reference, days]) if (result.error) throw result.error;
  return buildPrivateData(snapshot.data, reference.data, days.data);
}

/** The owner's S&P 500 screener, browsed in the browser from the latest private snapshot. */
export default function PrivateScreener({ signOut }: { signOut: ReactNode }) {
  const [data, setData] = useState<PrivateData>();
  const [failedAt, setFailedAt] = useState<number>();
  const [now, setNow] = useState(() => Date.now());

  const latestReload = useRef(0);

  // The watchlist lives in this browser only. Other tabs' changes arrive as storage events.
  const [watchlist, setWatchlist] = useState(() => readWatchlist(window.localStorage));
  const [view, setView] = useState<"all" | "watchlist">("all");
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === WATCHLIST_KEY || event.key === null) setWatchlist(readWatchlist(window.localStorage));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const changeWatchlist = useCallback((next: string[]) => {
    setWatchlist(next);
    setSaveFailed(!saveWatchlist(window.localStorage, next));
  }, []);

  const reload = useCallback(() => {
    // Only the newest reload may update the page, so a slow older response can't
    // move prices backward or report an outage after a later success.
    const id = ++latestReload.current;
    loadPrivateData().then(
      (next) => {
        if (id !== latestReload.current) return;
        setData(next);
        setFailedAt(undefined);
        setNow(Date.now());
      },
      () => {
        if (id === latestReload.current) setFailedAt(Date.now());
      },
    );
  }, []);

  useEffect(() => {
    reload();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") reload();
    }, RELOAD_MS);
    // Labels age with the clock even while the store is unreachable.
    const clock = setInterval(() => setNow(Date.now()), CLOCK_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      clearInterval(clock);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [reload]);

  const fetchPage = useCallback<FetchPage>(async (_signal, query) => {
    const all = data?.rows ?? [];
    const watched = new Set(watchlist);
    const rows = view === "watchlist" ? all.filter((row) => watched.has(row.symbol)) : all;
    const page = browseRows(rows, query);
    return {
      ...page,
      limit: query.limit,
      offset: query.offset,
      provenance: "private-snapshot",
      source_name: "Public.com 1-minute bars (private)",
      as_of: data?.snapshot?.cutoff ?? null,
      stale: null,
      currency: "USD",
    };
  }, [data, watchlist, view]);

  const unavailable = failedAt !== undefined && (
    <p role="alert">
      Private data is unavailable right now (last error {formatDay(easternDate(failedAt))}{" "}
      {formatTime(failedAt)}).{data ? " Showing the last prices that loaded." : ""}
    </p>
  );

  if (!data) {
    return (
      <section aria-labelledby="stocks-heading">
        <h2 id="stocks-heading">Stocks</h2>
        {unavailable || <p role="status">Loading private prices…</p>}
        {failedAt !== undefined && <button type="button" onClick={reload}>Try again</button>}
        {signOut}
      </section>
    );
  }

  const freshness = describeFreshness(now, data.snapshot, data.days);
  const snapshot = data.snapshot;
  const sourceNote = (
    <div className="private-source">
      <p>
        Data source: Public.com 1-minute bars (private).{" "}
        {snapshot && <>
          As of <time dateTime={snapshot.cutoff}>{formatDay(snapshot.session_date)} {formatTime(snapshot.cutoff)}</time>.
          {" "}Published {formatTime(snapshot.published_at)}.
          {" "}{snapshot.symbol_count - snapshot.missing} of {snapshot.symbol_count} prices.
        </>}
      </p>
      <p className={freshness.stale ? "freshness warning" : "freshness"} role={freshness.stale ? "alert" : undefined}>
        {freshness.message}
      </p>
      {!snapshot && data.referenceCount === 0 && (
        <p>No private data is visible to this account yet. The owner account sees data once the stock list and the first snapshot are loaded.</p>
      )}
      {unavailable}
      {signOut}
    </div>
  );

  const watched = new Set(watchlist);
  const inList = data.rows.filter((row) => watched.has(row.symbol)).length;
  const toolbar = (
    <div className="watchlist-bar" role="group" aria-label="Stocks to show">
      <button type="button" aria-pressed={view === "all"} onClick={() => setView("all")}>
        All stocks
      </button>
      <button type="button" aria-pressed={view === "watchlist"} onClick={() => setView("watchlist")}>
        My watchlist ({inList})
      </button>
      {view === "watchlist" && inList === 0 && (
        <p role="status">Your watchlist is empty. Choose All stocks and press Watch on a row to add it.</p>
      )}
      {saveFailed && (
        <p role="alert">This browser wouldn't save your watchlist. It will reset when you reload.</p>
      )}
    </div>
  );
  const rowAction = {
    header: "Watchlist",
    render: ({ symbol }: { symbol: string }) => watched.has(symbol) ? (
      <button type="button" aria-label={`Remove ${symbol} from watchlist`}
        onClick={() => changeWatchlist(removeFromWatchlist(watchlist, symbol))}>
        Remove
      </button>
    ) : (
      <button type="button" aria-label={`Add ${symbol} to watchlist`}
        disabled={watchlist.length >= WATCHLIST_LIMIT}
        onClick={() => changeWatchlist(addToWatchlist(watchlist, symbol))}>
        Watch
      </button>
    ),
  };

  return <Screener fetchPage={fetchPage} sourceNote={sourceNote} onReload={reload} toolbar={toolbar} rowAction={rowAction} resetKey={view} />;
}
