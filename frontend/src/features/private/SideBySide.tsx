import type { ScreenerRow } from "../screener/browse";
import { barNote } from "../screener/StockTable";
import { changeNote, withChange, type Baseline } from "./changes";

const MOVERS = 10;
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

const size = (row: ScreenerRow) => (row.change_pct == null ? -1 : Math.abs(row.change_pct));
const biggestFirst = (a: ScreenerRow, b: ScreenerRow) => size(b) - size(a) || a.symbol.localeCompare(b.symbol);
const tone = (value: number) => (value > 0 ? "gain" : value < 0 ? "loss" : "");

function List({ id, title, empty, rows, onOpen }: {
  id: string; title: string; empty: string; rows: ScreenerRow[]; onOpen: (symbol: string, within: string) => void;
}) {
  return (
    <div>
      <h3 id={id}>{title} ({rows.length})</h3>
      {rows.length === 0 ? <p>{empty}</p> : (
        <div className="table-scroll" tabIndex={0} role="region" aria-labelledby={id}>
          <table aria-labelledby={id}>
            <thead>
              <tr>
                <th scope="col">Symbol</th>
                <th scope="col" className="numeric">Price</th>
                <th scope="col" className="numeric">Change</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.symbol}>
                  <th scope="row">
                    <button type="button" className="symbol-link" data-symbol={row.symbol}
                      onClick={() => onOpen(row.symbol, `[aria-labelledby="${id}"]`)}>{row.symbol}</button>
                  </th>
                  <td className="numeric">
                    {row.price === null ? "No price" : usd.format(row.price)}
                    {row.older_bar && <span className="bar-time older-bar">{barNote(row)}</span>}
                  </td>
                  <td className={`numeric ${tone(row.change_pct ?? 0)}`}>
                    {row.change_pct == null ? "—" : `${percent.format(row.change_pct)}%`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Replaces the main table with today's movers beside the watchlist, both measured the same way. */
export default function SideBySide({ rows, baseline, loading, watched, onOpen }: {
  rows: readonly ScreenerRow[];
  /** Today's first prices; undefined while loading or when there are none for this session. */
  baseline: Baseline | undefined;
  loading: boolean;
  watched: ReadonlySet<string>;
  onOpen: (symbol: string, within: string) => void;
}) {
  const changed = withChange(rows, baseline).sort(biggestFirst);
  return (
    <>
      <p>
        {baseline ? changeNote("movers", baseline)
          : loading ? "Loading comparison prices…" : "Today’s changes are unavailable right now."}
      </p>
      <div className="side-by-side">
        <List id="side-movers" title="Biggest movers" empty="No moves to show yet." onOpen={onOpen}
          rows={changed.filter((row) => row.change_pct != null).slice(0, MOVERS)} />
        <List id="side-watchlist" title="My watchlist" onOpen={onOpen}
          empty="Your watchlist is empty. Choose All stocks and press Watch on a row to add it."
          rows={changed.filter((row) => watched.has(row.symbol))} />
      </div>
    </>
  );
}
