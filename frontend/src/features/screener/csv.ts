// The table's columns, and the current view as a CSV file. Only type imports, so node can test it.
import type { StockQuery } from "./api";
import type { ScreenerRow } from "./browse";
import type { FetchPage } from "./Screener";
import type { RowAction } from "./StockTable";

// `about` is the column's entry under "About the columns": what it is and where it comes from.
const columns = [
  { key: "symbol", label: "Symbol", numeric: false, about: "The stock's ticker. From the private S&P 500 list." },
  { key: "name", label: "Company", numeric: false, about: "The company's name. From the private S&P 500 list." },
  { key: "sector", label: "Sector", numeric: false, about: "The company's GICS sector, one of the market's standard industry groups. From the private S&P 500 list." },
  { key: "price", label: "Price (USD)", numeric: true, about: "The close of the newest completed one-minute bar collected for the stock, not a live quote. From Public.com." },
  { key: "market_cap", label: "Market cap (USD)", numeric: true, about: "What all the company's shares are worth together. From Finnhub; the date it was fetched is shown above the table." },
  { key: "pe_ratio", label: "P/E ratio", numeric: true, about: "Share price divided by earnings per share over the last twelve months. From Finnhub; the date it was fetched is shown above the table." },
  { key: "dividend_yield", label: "Dividend yield (%)", numeric: true, about: "The year's dividends as a percent of the share price. From Finnhub; the date it was fetched is shown above the table." },
  { key: "eps", label: "Past-year profit per share (USD)", numeric: true, about: "Profit divided by the number of shares over the last twelve months; a loss is negative. From Finnhub; the date it was fetched is shown above the table." },
  { key: "revenue_growth", label: "Sales growth (%)", numeric: true, about: "How much sales over the last twelve months grew, or shrank if negative, against the twelve months before. From Finnhub; the date it was fetched is shown above the table." },
  { key: "net_margin", label: "Profit margin (%)", numeric: true, about: "How many dollars of each $100 of sales were left as profit over the last twelve months, after all costs and taxes; a loss is negative. From Finnhub; the date it was fetched is shown above the table." },
  { key: "debt_to_equity", label: "Debt to equity", numeric: true, about: "What the company has borrowed divided by what belongs to its shareholders on its books, at the latest quarter: 1 means as much debt as that. Unavailable when debts and other bills are more than everything it owns. Banks and other lenders are not comparable with the rest. From Finnhub; the date it was fetched is shown above the table." },
  { key: "price_to_sales", label: "Price to sales", numeric: true, about: "What the whole company costs on the market divided by its sales over the last twelve months. From Finnhub; the date it was fetched is shown above the table." },
  { key: "price_to_book", label: "Price to book", numeric: true, about: "Share price divided by what belongs to shareholders on the company's books, per share. Unavailable when that is nothing or less, or Finnhub has no recent figure. From Finnhub; the date it was fetched is shown above the table." },
  { key: "return_on_equity", label: "Return on equity (%)", numeric: true, about: "Profit over the last twelve months as a percent of what belongs to shareholders on the company's books; a loss is negative. Unavailable when Finnhub has no recent book figure. From Finnhub; the date it was fetched is shown above the table." },
  { key: "quick_ratio", label: "Quick ratio", numeric: true, about: "Cash and what can quickly become cash, divided by the bills due within a year: 1 or more covers them. Finnhub has none for banks. From Finnhub; the date it was fetched is shown above the table." },
  { key: "payout_ratio", label: "Payout ratio (%)", numeric: true, about: "The percent of the last year's profit paid out as dividends; over 100 means more than it earned. Unavailable for a company that pays none or lost money. From Finnhub; the date it was fetched is shown above the table." },
  { key: "dividend_growth", label: "Dividend growth, 5 years (%)", numeric: true, about: "How much the dividend grew a year, on average, over five years; negative means it shrank. Unavailable for a company that pays none. From Finnhub; the date it was fetched is shown above the table." },
] as const;

/** A column only one build has; its label stays out of the other build. */
export interface AddedColumn { key: "from_high_pct" | "from_peak_pct"; label: string; numeric: true; about: string }

/** The change screens drop the fundamentals and added columns, and put the change next to the symbol so a phone shows it. */
export function tableColumns(baselineLabel?: string, added: readonly AddedColumn[] = []) {
  if (!baselineLabel) return [...columns, ...added];
  const [symbol, name, sector, price] = columns;
  return [
    symbol,
    { key: "change_pct", label: "Change (%)", numeric: true, about: "How far the price has moved from this view's comparison price. Worked out from Public.com prices." },
    name,
    price,
    { key: "baseline_price", label: baselineLabel, numeric: true, about: "The comparison price; the note above the table says when it is from. From Public.com." },
    sector,
  ] as const;
}

export type Column = AddedColumn | Exclude<ReturnType<typeof tableColumns>[number], AddedColumn>;
export interface Layout { order: string[]; pinned: string[] }
export type Layouts = Record<string, Layout>;

export const COLUMNS_KEY = "stock-vision:columns:v1";
export const PIN_LIMIT = 2;

/** Drops anything that isn't a screen's order and pinned column names. */
export function cleanLayouts(value: unknown): Layouts {
  if (!value || typeof value !== "object") return {};
  const names = (list: unknown) => Array.isArray(list)
    ? [...new Set(list.filter((key): key is string => typeof key === "string"))] : [];
  return Object.fromEntries(Object.entries(value).map(([screen, layout]) =>
    [screen, { order: names(layout?.order), pinned: names(layout?.pinned) }]));
}

/** Symbol, then the pinned columns, then the rest. Unknown names are ignored, new columns go last. */
export function arrange(columns: readonly Column[], layout?: Layout) {
  const [symbol, ...movable] = columns;
  const place = (column: Column) => {
    const index = layout?.order.indexOf(column.key) ?? -1;
    return index < 0 ? Number.MAX_SAFE_INTEGER : index;
  };
  const sorted = movable.sort((a, b) => place(a) - place(b));
  const pinned = sorted.filter(({ key }) => layout?.pinned.includes(key)).slice(0, PIN_LIMIT);
  const rest = sorted.filter((column) => !pinned.includes(column));
  return { columns: [symbol, ...pinned, ...rest], pinned: pinned.length };
}

export const EXPORT_LIMIT = 2000;

/** Every row behind the current view, not only the page on screen, up to EXPORT_LIMIT. */
export async function fetchAllRows(fetchPage: FetchPage, signal: AbortSignal, query: StockQuery) {
  const rows: ScreenerRow[] = [];
  let total: number;
  do {
    const page = await fetchPage(signal, { ...query, limit: 100, offset: rows.length });
    total = page.total;
    if (page.items.length === 0) break;
    rows.push(...page.items);
  } while (rows.length < total && rows.length < EXPORT_LIMIT);
  return { rows, total };
}

function cell(value: string | number | null | undefined): string {
  if (value == null) return "";
  if (typeof value === "number") return String(value);
  // A spreadsheet would run text that starts like a formula.
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Numbers stay unformatted. The bar time is added when any row has one. */
export function toCsv(rows: readonly ScreenerRow[], columns: readonly Column[], extra: readonly RowAction[] = []): string {
  const shown: { key: keyof ScreenerRow; label: string }[] = [...columns];
  if (rows.some((row) => row.bar_end)) shown.push({ key: "bar_end", label: "Bar ended" });
  const added = extra.filter(({ text }) => text);
  return [
    [...shown.map(({ label }) => label), ...added.map(({ header }) => header)].map(cell),
    ...rows.map((row) => [
      ...shown.map(({ key }) => row[key] as string | number | null | undefined),
      ...added.map(({ text }) => text!(row)),
    ].map((value) => cell(value))),
  ].map((line) => `${line.join(",")}\r\n`).join("");
}
