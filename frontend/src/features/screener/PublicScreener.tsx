import { useCallback } from "react";
import { fetchStocks, type StockPage } from "./api";
import { browseRows, type ScreenerRow } from "./browse";
import Screener, { type FetchPage } from "./Screener";
import { useWatchlist } from "./useWatchlist";

const ALL_ROWS_LIMIT = 100; // The API's page-size cap.
const MAX_PAGES = 20;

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
 */
export default function PublicScreener() {
  const { watchlist, view, toolbar, rowAction } = useWatchlist();

  const fetchPage = useCallback<FetchPage>(async (signal, query) => {
    if (view === "all") return fetchStocks(signal, query);
    const { rows, ...meta } = await fetchEveryRow(signal, query);
    const watched = new Set(watchlist);
    const page = browseRows(rows.filter((row) => watched.has(row.symbol)), query);
    // Keep the sector list of the whole sample so the filter doesn't shrink to the watched stocks.
    return { ...meta, ...page, sectors: meta.sectors, limit: query.limit, offset: query.offset };
  }, [view, watchlist]);

  return <Screener fetchPage={fetchPage} toolbar={toolbar} rowAction={rowAction} resetKey={view} />;
}
