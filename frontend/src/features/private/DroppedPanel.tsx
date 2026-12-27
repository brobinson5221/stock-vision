import type { ScreenerRow } from "../screener/browse";
import { barNote } from "../screener/StockTable";
import { useStored } from "../screener/useStored";
import { cleanDropped, DROPPED_KEY } from "../screener/watchlist";
import { formatDay } from "./market";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", {
  style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

/** Replaces the main table with the stocks taken off the watchlist and what each did afterwards. */
export default function DroppedPanel({ rows, watched }: { rows: readonly ScreenerRow[]; watched: ReadonlySet<string> }) {
  const [dropped] = useStored(DROPPED_KEY, cleanDropped);
  // A stock watched again is no longer a removed one. Newest removal first.
  const list = Object.entries(dropped).filter(([symbol]) => !watched.has(symbol)).reverse();
  if (list.length === 0) {
    return <p role="status">Nothing here yet. A stock you remove from your watchlist from now on is listed here.</p>;
  }
  const bySymbol = new Map(rows.map((row) => [row.symbol, row]));
  return (
    <>
      <p id="dropped-note">
        Stocks you took off your watchlist, and how each price has changed since. “Price then” is the one on screen
        when you pressed Remove. Splits and dividends are not adjusted. Watching a stock again takes it off this list.
      </p>
      <div className="table-scroll" tabIndex={0} role="region" aria-label="Removed stocks">
        <table aria-label="Removed stocks" aria-describedby="dropped-note">
          <thead>
            <tr>
              {["Symbol", "Removed", "Price then", "Price now", "Since removal"].map((name, index) => (
                <th key={name} scope="col" className={index > 1 ? "numeric" : undefined}>{name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map(([symbol, { day, price }]) => {
              const row = bySymbol.get(symbol);
              const now = row?.price ?? null;
              // Rounded to what is shown, so a change that prints as 0.00% is not coloured as a loss.
              const change = now === null || price === null ? null : Math.round((now - price) / price * 10000) / 10000;
              return (
                <tr key={symbol}>
                  <th scope="row">{symbol}</th>
                  <td>{formatDay(day)}</td>
                  <td className="numeric">{price === null ? "—" : usd.format(price)}</td>
                  <td className="numeric">
                    {now === null ? "—" : usd.format(now)}
                    {row?.older_bar && <span className="bar-time older-bar">{barNote(row)}</span>}
                  </td>
                  <td className={`numeric ${change !== null && change > 0 ? "gain" : change !== null && change < 0 ? "loss" : ""}`}>
                    {change === null ? "—" : percent.format(change)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
