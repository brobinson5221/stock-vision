import { Fragment, useLayoutEffect, useRef, type ReactNode } from "react";
import type { StockSort } from "./api";
import type { ScreenerRow } from "./browse";
import type { Column } from "./csv";
import { usd } from "./format";

/** Large amounts such as market cap: $4.91T, $504.07B. Display only; sort, filters and CSV use the number. */
export const compactUsd = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 2,
});
const ratio = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const barTime = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York",
});

// The company figures that are percents; the rest are plain multiples.
const PERCENTS = ["revenue_growth", "net_margin", "return_on_equity", "payout_ratio", "dividend_growth"] as const;
type CompanyFigure = typeof PERCENTS[number] | "debt_to_equity" | "price_to_sales" | "price_to_book" | "quick_ratio";

export function companyFigure(key: CompanyFigure, value: number | null | undefined) {
  if (value == null) return "Unavailable";
  return `${ratio.format(value)}${(PERCENTS as readonly string[]).includes(key) ? "%" : ""}`;
}

/** When a private price's bar ended, for places outside the table. */
export function barNote(stock: ScreenerRow) {
  if (stock.price === null || !stock.bar_end) return "";
  return ` bar ended ${barTime.format(new Date(stock.bar_end))} ET${stock.older_bar ? " (older bar)" : ""}${stock.doubted ? " (second source differs)" : ""}`;
}

function PriceCell({ stock, className }: { stock: ScreenerRow; className: string }) {
  if (stock.price === null) return <td className={className}>No price</td>;
  if (!stock.bar_end) return <td className={className}>{usd.format(stock.price)}</td>;
  const ended = `${barTime.format(new Date(stock.bar_end))} ET`;
  return (
    <td className={className} title={`Bar ended ${ended}${stock.older_bar ? ", more than 5 minutes before the snapshot" : ""}`}>
      {usd.format(stock.price)}
      <span className="bar-time">
        Bar ended <time dateTime={stock.bar_end}>{ended}</time>
        {stock.older_bar && <span className="older-bar"> (older bar)</span>}
        {stock.doubted && <span className="older-bar"> (second source differs)</span>}
      </span>
    </td>
  );
}

const percent = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

function ChangeCell({ change, className }: { change: number | null | undefined; className: string }) {
  return (
    <td className={`${className}${change ? (change > 0 ? " gain" : " loss") : ""}`}>
      {change == null ? "Unavailable" : `${percent.format(change)}%`}
    </td>
  );
}

function Cell({ column, stock, pinned }: {
  column: Exclude<Column["key"], "symbol">;
  stock: ScreenerRow;
  pinned: boolean;
}) {
  const pin = pinned ? " pinned" : "";
  const number = `numeric${pin}`;
  const usdOr = (value: number | null | undefined, missing: string, format = usd) =>
    <td className={number}>{value == null ? missing : format.format(value)}</td>;
  switch (column) {
    case "change_pct": return <ChangeCell change={stock.change_pct} className={number} />;
    case "price": return <PriceCell stock={stock} className={number} />;
    case "baseline_price": return usdOr(stock.baseline_price, "No price");
    case "eps": return usdOr(stock.eps, "Unavailable");
    case "revenue_growth":
    case "net_margin":
    case "debt_to_equity":
    case "price_to_sales":
    case "price_to_book":
    case "return_on_equity":
    case "quick_ratio":
    case "payout_ratio":
    case "dividend_growth":
      return <td className={number}>{companyFigure(column, stock[column])}</td>;
    case "market_cap": return usdOr(stock.market_cap, "Unavailable", compactUsd);
    case "from_high_pct":
    case "from_peak_pct": {
      const below = stock[column];
      return <td className={number}>{below == null ? "Unavailable"
        : below === 0 ? "At high" : `${percent.format(below)}%`}</td>;
    }
    case "pe_ratio":
      return <td className={number}>{stock.pe_ratio === null ? "Unavailable" : ratio.format(stock.pe_ratio)}</td>;
    case "dividend_yield":
      return <td className={number}>{stock.dividend_yield == null ? "Unavailable" : `${ratio.format(stock.dividend_yield)}%`}</td>;
    default: return <td className={pinned ? "pinned" : undefined}>{stock[column]}</td>;
  }
}

// The most of the table's width that Symbol and the pinned columns may cover.
const PINNED_SHARE = 0.6;

/** Sets where each pinned column sticks, and unsticks those that would leave no room to scroll. */
function usePinnedPositions(pinned: number) {
  const ref = useRef<HTMLTableElement>(null);
  useLayoutEffect(() => {
    const table = ref.current!;
    const scroller = table.parentElement!;
    const place = () => {
      let start = 0;
      let fits = true;
      let edge = 0;
      for (let index = 0; index <= pinned; index++) {
        const width = table.rows[0].cells[index].offsetWidth;
        fits &&= index === 0 || start + width <= scroller.clientWidth * PINNED_SHARE;
        for (const row of table.rows) {
          row.cells[index].style.position = fits ? "" : "static";
          row.cells[index].style.insetInlineStart = `${start}px`;
        }
        if (fits) start += width;
        // Not the style just set: a narrow screen's stylesheet also unsticks pins.
        if (getComputedStyle(table.rows[0].cells[index]).position === "sticky") edge = index;
      }
      // A line where the other columns slide underneath.
      for (const row of table.rows) {
        [...row.cells].forEach((cell, index) => cell.toggleAttribute("data-edge", pinned > 0 && index === edge));
      }
      // Keeps a focused control from scrolling in underneath the pinned columns.
      scroller.style.scrollPaddingInlineStart = pinned ? `${start}px` : "";
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(table);
    observer.observe(scroller); // The table has a minimum width, so it alone misses a narrower window.
    return () => observer.disconnect();
  });
  return ref;
}

/** An extra last column, such as the private page's Watch button. */
export interface RowAction {
  header: string;
  /** What the column is and where it comes from; columns of buttons have none. */
  about?: string;
  render: (stock: ScreenerRow) => ReactNode;
  /** The column's value in a CSV export; columns of buttons leave it out. */
  text?: (stock: ScreenerRow) => string;
  /** Sits beside the price instead of at the end, wherever the price column is moved. */
  afterPrice?: boolean;
}

export default function StockTable({ stocks, sort, busy, onSort, rowActions = [], columns, pinned, onSymbol }: {
  stocks: readonly ScreenerRow[];
  sort: StockSort;
  busy: boolean;
  onSort: (key: StockSort["sortBy"]) => void;
  rowActions?: readonly RowAction[];
  /** In display order, Symbol first. */
  columns: readonly Column[];
  /** How many columns after Symbol stay in view when scrolling sideways. */
  pinned: number;
  /** Makes each symbol a button that opens that stock. */
  onSymbol?: (symbol: string) => void;
}) {
  const ref = usePinnedPositions(pinned);
  const [, ...movable] = columns;
  const beside = rowActions.filter((action) => action.afterPrice);
  const last = rowActions.filter((action) => !action.afterPrice);
  const classes = (index: number, numeric: boolean) =>
    [numeric && "numeric", index <= pinned && "pinned"].filter(Boolean).join(" ") || undefined;
  return (
    <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="stock-table-caption">
      <table ref={ref} aria-busy={busy}>
        <caption id="stock-table-caption">Stock results · Amounts in USD</caption>
        <thead>
          <tr>
            {columns.map(({ key, label, numeric }, index) => (
              <Fragment key={key}>
                <th scope="col" className={classes(index, numeric)}
                  aria-sort={sort.sortBy === key ? (sort.sortDir === "asc" ? "ascending" : "descending") : undefined}>
                  <button className="table-sort" type="button" onClick={() => onSort(key)}>
                    {label}<span className="sort-indicator" aria-hidden="true" />
                  </button>
                </th>
                {key === "price" && beside.map(({ header }) => <th key={header} scope="col">{header}</th>)}
              </Fragment>
            ))}
            {last.map(({ header }) => <th key={header} scope="col">{header}</th>)}
          </tr>
        </thead>
        <tbody>
          {stocks.map((stock) => (
            <tr key={stock.symbol}>
              <th scope="row" className="pinned">
                {onSymbol ? (
                  <button type="button" className="symbol-link" data-symbol={stock.symbol}
                    onClick={() => onSymbol(stock.symbol)}>{stock.symbol}</button>
                ) : stock.symbol}
                {stock.split_note && <span className="split-note">{stock.split_note}</span>}
              </th>
              {movable.map(({ key }, index) => (
                <Fragment key={key}>
                  <Cell column={key as Exclude<Column["key"], "symbol">} stock={stock} pinned={index < pinned} />
                  {key === "price" && beside.map(({ header, render }) => <td key={header}>{render(stock)}</td>)}
                </Fragment>
              ))}
              {last.map(({ header, render }) => <td key={header}>{render(stock)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
