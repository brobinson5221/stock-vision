import { useCallback, useEffect, useState } from "react";
import { fetchStocks, type StockPage } from "./api";
import { browseRows, type ScreenerRow } from "./browse";
import Compare, { type Picks } from "./Compare";
import MoversBoard from "./MoversBoard";
import { CHANGE_SCREENS, withSampleChange } from "./sampleChange";
import Screener, { SourceLine, type FetchPage } from "./Screener";
import { useWatchlist } from "./useWatchlist";

const ALL_ROWS_LIMIT = 100; // The API's page-size cap.
const MAX_PAGES = 20;
const BIGGEST_FIRST = { sortBy: "change_pct", sortDir: "desc" } as const;
const EVERY_STOCK = { limit: ALL_ROWS_LIMIT, offset: 0, q: "", sector: "", ranges: {}, sortBy: "symbol", sortDir: "asc" } as const;

/** Every row the public API serves, fetched a page at a time. */
async function fetchEveryRow(signal: AbortSignal, query: Parameters<typeof fetchStocks>[1]): Promise<StockPage & { rows: ScreenerRow[] }> {
  const everything = { ...query, limit: ALL_ROWS_LIMIT, q: "", sector: "", ranges: {} };
  const first = await fetchStocks(signal, { ...everything, offset: 0 });
  const rows: ScreenerRow[] = [...first.items];
  for (let page = 1; rows.length < first.total && page < MAX_PAGES; page++) {
    rows.push(...(await fetchStocks(signal, { ...everything, offset: page * ALL_ROWS_LIMIT })).items);
  }
  return { ...first, rows };
}

/**
 * The public screener over the fictional sample data, with the same watchlist as the private page.
 * The watchlist is this browser's local storage only; the API never sees it.
 * The movers and last-close views are mockups with made-up comparison prices.
 */
export default function PublicScreener() {
  const { grouped, view, toolbar, rowActions, resetKey } = useWatchlist(undefined, CHANGE_SCREENS);
  const changeScreen = CHANGE_SCREENS.find((screen) => screen.id === view);

  // Only the watchlist view depends on the saved tickers; a Watch press must not reload the others.
  const onlyWatched = view === "watchlist" ? grouped : undefined;

  // Every sample stock, for the tiles over "All stocks" and for the compare view.
  const [board, setBoard] = useState<ScreenerRow[]>([]);
  // Where those rows came from: compare can load them after the table's own request failed.
  const [boardSource, setBoardSource] = useState<StockPage>();
  const [boardState, setBoardState] = useState<"loading" | "error" | "ready">("loading");
  const [picks, setPicks] = useState<Picks>(["", ""]);
  const needsBoard = view === "all" || view === "compare";
  const [reloads, setReloads] = useState(0);
  useEffect(() => {
    if (!needsBoard) return;
    const controller = new AbortController();
    fetchEveryRow(controller.signal, EVERY_STOCK).then(
      ({ rows, ...source }) => {
        if (controller.signal.aborted) return;
        setBoard(withSampleChange(rows, "movers"));
        setBoardSource(source);
        setBoardState("ready");
      },
      () => {
        if (controller.signal.aborted) return;
        setBoard([]);
        setBoardSource(undefined);
        setBoardState("error");
      },
    );
    return () => controller.abort();
  }, [needsBoard, reloads]);

  const fetchPage = useCallback<FetchPage>(async (signal, query) => {
    if (needsBoard) return fetchStocks(signal, query);
    // The API can't sort by change, so ask it for symbol order and sort here.
    const { rows, ...meta } = await fetchEveryRow(signal, { ...query, sortBy: "symbol", sortDir: "asc" });
    const watched = new Set(onlyWatched);
    const page = browseRows(changeScreen ? withSampleChange(rows, changeScreen.id)
      : rows.filter((row) => watched.has(row.symbol)), query);
    // Keep the sector list of the whole sample so the filter doesn't shrink to the watched stocks.
    return { ...meta, ...page, sectors: meta.sectors, limit: query.limit, offset: query.offset };
  }, [needsBoard, onlyWatched, changeScreen]);

  const compare = board.length === 0 && boardState !== "ready" ? (
    boardState === "loading" ? <p role="status">Loading stocks…</p> : <>
      <p role="alert">Unable to load stocks.</p>
      <button type="button" onClick={() => {
        setBoardState("loading");
        setReloads((count) => count + 1);
      }}>Try again</button>
    </>
  ) : <Compare rows={board} picks={picks} onPick={setPicks} />;

  return <Screener fetchPage={fetchPage} toolbar={toolbar} onReload={() => setReloads((count) => count + 1)}
    board={view === "all" && <MoversBoard rows={board} note="Biggest moves across all sample stocks. The changes are made up." />} rowActions={rowActions} resetKey={resetKey}
    panel={view === "compare" ? compare : undefined}
    sourceNote={view === "compare" ? <>{boardSource && <SourceLine {...boardSource} />}</> : undefined}
    baselineLabel={changeScreen?.baselineLabel} defaultSort={changeScreen && BIGGEST_FIRST} />;
}
