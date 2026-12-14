import type { ReactNode } from "react";
import type { StockSort } from "./api";
import type { ScreenerRow } from "./browse";
import { tableColumns } from "./csv";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const ratio = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const barTime = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York",
});

function PriceCell({ stock }: { stock: ScreenerRow }) {
  if (stock.price === null) return <td className="numeric">No price</td>;
  if (!stock.bar_end) return <td className="numeric">{usd.format(stock.price)}</td>;
  const ended = `${barTime.format(new Date(stock.bar_end))} ET`;
  return (
    <td className="numeric" title={`Bar ended ${ended}${stock.older_bar ? ", more than 5 minutes before the snapshot" : ""}`}>
      {usd.format(stock.price)}
      <span className="bar-time">
        Bar ended <time dateTime={stock.bar_end}>{ended}</time>
        {stock.older_bar && <span className="older-bar"> (older bar)</span>}
      </span>
    </td>
  );
}

const percent = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

function ChangeCell({ change }: { change: number | null | undefined }) {
  return (
    <td className={`numeric${change ? (change > 0 ? " gain" : " loss") : ""}`}>
      {change == null ? "Unavailable" : `${percent.format(change)}%`}
    </td>
  );
}

/** An extra last column, such as the private page's Watch button. */
export interface RowAction {
  header: string;
  render: (stock: ScreenerRow) => ReactNode;
  /** The column's value in a CSV export; columns of buttons leave it out. */
  text?: (stock: ScreenerRow) => string;
}

export default function StockTable({ stocks, sort, busy, onSort, rowActions = [], baselineLabel }: {
  stocks: readonly ScreenerRow[];
  sort: StockSort;
  busy: boolean;
  onSort: (key: StockSort["sortBy"]) => void;
  rowActions?: readonly RowAction[];
  /** Shows the comparison and change columns under this heading. */
  baselineLabel?: string;
}) {
  return (
    <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="stock-table-caption">
      <table aria-busy={busy}>
        <caption id="stock-table-caption">Stock results · Amounts in USD</caption>
        <thead>
          <tr>
            {tableColumns(baselineLabel).map(({ key, label, numeric }) => (
              <th key={key} scope="col" className={numeric ? "numeric" : undefined}
                aria-sort={sort.sortBy === key ? (sort.sortDir === "asc" ? "ascending" : "descending") : undefined}>
                <button className="table-sort" type="button" onClick={() => onSort(key)}>
                  {label}<span className="sort-indicator" aria-hidden="true" />
                </button>
              </th>
            ))}
            {rowActions.map(({ header }) => <th key={header} scope="col">{header}</th>)}
          </tr>
        </thead>
        <tbody>
          {stocks.map((stock) => (
            <tr key={stock.symbol}>
              <th scope="row">{stock.symbol}</th>
              {baselineLabel ? <>
                <ChangeCell change={stock.change_pct} />
                <td>{stock.name}</td>
                <PriceCell stock={stock} />
                <td className="numeric">{stock.baseline_price == null ? "No price" : usd.format(stock.baseline_price)}</td>
                <td>{stock.sector}</td>
              </> : <>
                <td>{stock.name}</td>
                <td>{stock.sector}</td>
                <PriceCell stock={stock} />
                <td className="numeric">{stock.market_cap === null ? "Unavailable" : usd.format(stock.market_cap)}</td>
                <td className="numeric">{stock.pe_ratio === null ? "Unavailable" : ratio.format(stock.pe_ratio)}</td>
              </>}
              {rowActions.map(({ header, render }) => <td key={header}>{render(stock)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
