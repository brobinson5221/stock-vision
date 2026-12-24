import { useEffect, useState, type ReactNode } from "react";
import { fetchStocks, StockRangeError, type StockPage, type StockQuery, type StockSort } from "./api";
import type { ScreenerRow } from "./browse";
import ColumnsPanel from "./ColumnsPanel";
import { arrange, cleanLayouts, COLUMNS_KEY, fetchAllRows, tableColumns, toCsv } from "./csv";
import RangeFilters from "./RangeFilters";
import SavedFilters from "./SavedFilters";
import { applyFilter } from "./filters";
import StockTable, { type RowAction } from "./StockTable";
import { useStored } from "./useStored";

/** A page of rows; the private page's rows may lack a price. */
export interface ScreenerPage extends Omit<StockPage, "items"> {
  items: ScreenerRow[];
}

export type FetchPage = (signal: AbortSignal, query: StockQuery) => Promise<ScreenerPage>;

type State =
  | { status: "loading"; page?: ScreenerPage }
  | { status: "error" }
  | { status: "invalid-range" }
  | { status: "ready"; page: ScreenerPage };

const snapshotTime = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

export function SourceLine({ provenance, source_name, as_of, stale }: Pick<ScreenerPage, "provenance" | "source_name" | "as_of" | "stale">) {
  return (
    <p>
      Data source: {source_name ?? provenance}.{" "}
      {as_of === null ? "Snapshot time unavailable." : (
        <>As of <time dateTime={as_of}>{snapshotTime.format(new Date(as_of))} UTC</time>.</>
      )}
      {stale && " Snapshot is stale."}
    </p>
  );
}

export default function Screener({ fetchPage = fetchStocks, sourceNote, onReload, toolbar, board, panel, rowActions, resetKey, baselineLabel, defaultSort }: {
  /** Loads one page; the public screener calls /api/stocks. */
  fetchPage?: FetchPage;
  /** Replaces the default data source line. */
  sourceNote?: ReactNode;
  /** Runs before the reload button fetches again. */
  onReload?: () => void;
  /** Controls shown above the filters, such as the private page's view switch. */
  toolbar?: ReactNode;
  /** Shown under the toolbar, such as movers tiles; a function also gets the sector filter. */
  board?: ReactNode | ((sector: string, onSector: (sector: string) => void) => ReactNode);
  /** Replaces the filters, table, and pages; the search, filters, and sort are kept for the way back. */
  panel?: ReactNode;
  /** Extra last columns on every row. */
  rowActions?: readonly RowAction[];
  /** Goes back to the first page when this changes, keeping the search, filters, and sort. */
  resetKey?: string;
  /** Turns the table into a change screen; see StockTable. */
  baselineLabel?: string;
  /** Sort applied when resetKey changes to a change screen. */
  defaultSort?: StockSort;
}) {
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState<StockQuery>({
    limit: 50, offset: 0, q: "", sector: "", ranges: {}, sortBy: "symbol", sortDir: "asc",
  });
  const [state, setState] = useState<State>({ status: "loading" });
  const [metadata, setMetadata] = useState<Pick<ScreenerPage, "provenance" | "source_name" | "as_of" | "stale" | "sectors">>();
  const [exporting, setExporting] = useState(false);
  // About the export that was pressed, so it stays even if the view has moved on since.
  const [exportNote, setExportNote] = useState("");
  const { offset, limit, q, sector } = query;
  // Said on the closed "Filters" button, so nothing is filtered out of sight.
  const activeFilters = [sector, ...Object.values(query.ranges)].filter((value) => value?.trim()).length;
  // The standard table and each change screen keep their own column order and pins.
  const [layouts, updateLayouts, layoutSaveFailed] = useStored(COLUMNS_KEY, cleanLayouts);
  const screen = baselineLabel ?? "standard";
  const { columns, pinned } = arrange(tableColumns(baselineLabel), layouts[screen]);
  const displayedPage = state.status === "ready" || state.status === "loading" ? state.page : undefined;
  const resultRange = displayedPage?.items.length
    ? `${displayedPage.offset + 1}–${displayedPage.offset + displayedPage.items.length}`
    : "0–0";

  // Adjusted while rendering, so no request ever goes out with the previous view's sort.
  const [lastResetKey, setLastResetKey] = useState(resetKey);
  if (lastResetKey !== resetKey) {
    setLastResetKey(resetKey);
    setState({ status: "loading" }); // The old view's rows must not appear under the new headings.
    // The API can't sort by change, so leaving a change screen returns to symbol order.
    const changeSort = query.sortBy === "change_pct" || query.sortBy === "baseline_price";
    const sort = defaultSort ?? (changeSort ? { sortBy: "symbol", sortDir: "asc" } as const : undefined);
    // A change screen hides the market cap and P/E filters, so none may stay applied out of sight.
    const ranges = baselineLabel
      ? Object.fromEntries(Object.entries(query.ranges).filter(([bound]) => bound.endsWith("_price")))
      : query.ranges;
    setQuery({ ...query, ...sort, ranges, offset: 0 });
  }

  function changeQuery(next: StockQuery, page?: ScreenerPage) {
    setState({ status: "loading", page });
    setQuery(next);
  }

  function changeTextFilter(filter: "q" | "sector", value: string) {
    changeQuery({ ...query, offset: 0, [filter]: value });
  }

  useEffect(() => {
    const controller = new AbortController();
    fetchPage(controller.signal, query).then(
      (page) => {
        if (!controller.signal.aborted) {
          const { provenance, source_name, as_of, stale, sectors } = page;
          setMetadata({ provenance, source_name, as_of, stale, sectors });
          // The results shrank under a later page: go to the last page that has rows.
          const last = Math.floor((page.total - 1) / query.limit) * query.limit;
          if (page.items.length === 0 && page.total > 0 && last < query.offset) {
            setQuery({ ...query, offset: last });
          } else {
            setState({ status: "ready", page });
          }
        }
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setState({ status: error instanceof StockRangeError ? "invalid-range" : "error" });
        }
      },
    );
    return () => controller.abort();
  }, [attempt, fetchPage, query]);

  // Keeps the view it started with: fetchPage, query, and columns are the ones at the press.
  async function exportCsv() {
    if (exporting) return;
    setExporting(true);
    setExportNote("");
    try {
      const { rows, total } = await fetchAllRows(fetchPage, new AbortController().signal, query);
      const link = document.createElement("a");
      // The mark at the start lets spreadsheets read non-English letters.
      link.href = URL.createObjectURL(new Blob(["\uFEFF", toCsv(rows, columns, rowActions)], { type: "text/csv" }));
      link.download = "stock-vision.csv";
      link.click();
      URL.revokeObjectURL(link.href);
      if (rows.length < total) setExportNote(`Only the first ${rows.length} of ${total} rows were saved.`);
    } catch {
      setExportNote("Unable to export. Please try again.");
    }
    setExporting(false);
  }

  return (
    <section aria-labelledby="stocks-heading">
      <h2 id="stocks-heading">Stocks</h2>
      {sourceNote ?? (metadata && <SourceLine {...metadata} />)}
      {toolbar}
      {typeof board === "function" ? board(sector, (next) => changeTextFilter("sector", next)) : board}
      {panel ?? <>
      <div className="filter-panel">
      <div className="stock-filters">
        <div>
          <label htmlFor="stock-search">Symbol or company</label>
          <input id="stock-search" type="search" maxLength={100} value={q}
            onChange={(event) => changeTextFilter("q", event.target.value)} />
        </div>
      </div>
      <button type="button" onClick={() => {
        setState({ status: "loading" });
        onReload?.();
        setAttempt((value) => value + 1);
      }}>
        Reload stocks
      </button>
      {" "}
      {/* aria-disabled while working, so the pressed button keeps keyboard focus. */}
      <button type="button" aria-disabled={exporting}
        disabled={state.status !== "ready" || state.page.total === 0} onClick={exportCsv}>
        Export CSV
      </button>
      <details className="panel filters-panel">
        <summary>Filters{activeFilters > 0 && ` (${activeFilters})`}</summary>
        <div className="stock-filters">
          <div>
            <label htmlFor="stock-sector">Sector</label>
            <select id="stock-sector" value={sector} disabled={!metadata}
              onChange={(event) => changeTextFilter("sector", event.target.value)}>
              <option value="">All sectors</option>
              {sector && !metadata?.sectors.includes(sector) && <option>{sector}</option>}
              {metadata?.sectors.map((option) => <option key={option}>{option}</option>)}
            </select>
          </div>
          <button type="button" onClick={() => changeQuery({ ...query, offset: 0, q: "", sector: "", ranges: {} })}>
            Clear filters
          </button>
        </div>
        <RangeFilters ranges={query.ranges} invalid={state.status === "invalid-range"} priceOnly={baselineLabel !== undefined}
          onChange={(bound, value) => changeQuery({
            ...query, offset: 0, ranges: { ...query.ranges, [bound]: value },
          })} />
      </details>
      {/* Outside the panel, so closing it doesn't hide why nothing shows. */}
      {state.status === "invalid-range" && (
        <p id="stock-range-error" role="alert">
          Enter finite numbers or leave a bound blank; market cap also takes 500B or 1.5T. Price and market cap must be zero or higher.
          Each minimum must be at most its maximum.
        </p>
      )}
      {exportNote && <p role="alert">{exportNote}</p>}
      <ColumnsPanel columns={tableColumns(baselineLabel)} layout={layouts[screen]}
        onChange={(change) => updateLayouts((current) => {
          const next = change(current[screen]);
          const others = Object.fromEntries(Object.entries(current).filter(([key]) => key !== screen));
          return next ? { ...others, [screen]: next } : others;
        })} />
      {layoutSaveFailed && <p role="alert">This browser wouldn't save your columns.</p>}
      <SavedFilters query={query} onApply={(saved) => changeQuery(applyFilter(query, saved, {
        columns: tableColumns(baselineLabel), changeScreen: baselineLabel !== undefined, fallback: defaultSort,
      }))} />
      </div>
      {state.status === "loading" && <p role="status">Loading stocks…</p>}
      {state.status === "error" && (
        <p role="alert">Unable to load stocks. Please try reloading.</p>
      )}
      {state.status === "ready" && <>
          <p role="status">
            Showing {resultRange} of {state.page.total} {state.page.total === 1 ? "stock" : "stocks"}.
          </p>
          {state.page.items.length === 0 && (
            <p>{state.page.total === 0 ? "No stocks found." : "No stocks on this page. Use Previous to return."}</p>
          )}
        </>}
      {displayedPage && displayedPage.items.length > 0 && (
        <StockTable stocks={displayedPage.items} sort={query} busy={state.status === "loading"} rowActions={rowActions}
          columns={columns} pinned={pinned}
          onSort={(sortBy) => changeQuery({
            ...query,
            offset: 0,
            sortBy,
            sortDir: query.sortBy === sortBy && query.sortDir === "asc" ? "desc" : "asc",
          }, displayedPage)} />
      )}
      <nav aria-label="Stock result pages" className="pagination">
        <button type="button" disabled={state.status === "loading" || offset === 0}
          onClick={() => changeQuery({ ...query, offset: Math.max(0, offset - limit) })}>
          Previous
        </button>
        <button type="button" disabled={state.status !== "ready" ||
          state.page.items.length === 0 || offset + limit >= state.page.total}
          onClick={() => changeQuery({ ...query, offset: offset + limit })}>
          Next
        </button>
      </nav>
      </>}
    </section>
  );
}
