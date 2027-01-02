// "Hidden": the stocks left out of every list, each with a way back.
import { useRef } from "react";
import type { ScreenerRow } from "../screener/browse";

export default function HiddenPanel({ hidden, rows, onShow }: {
  hidden: readonly string[];
  rows: readonly ScreenerRow[];
  onShow: (symbol: string) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const names = new Map(rows.map((row) => [row.symbol, row.name]));
  return (
    <section className="hidden-stocks" aria-labelledby="hidden-heading">
      <h3 id="hidden-heading" ref={heading} tabIndex={-1}>Hidden stocks</h3>
      <p>
        A hidden stock is left out of the lists, charts and morning email, and the market and sector figures are worked
        out without it. Your watchlist, notes and journal keep it. The close diary’s sentences are written for everyone
        stored, so they can still name it. To hide a stock, open its page and press “Hide this stock”.
      </p>
      {hidden.length === 0 ? <p role="status">No stocks are hidden.</p> : (
        <ul>
          {hidden.map((symbol) => (
            <li key={symbol}>
              <strong>{symbol}</strong> {names.get(symbol)}{" "}
              <button type="button" aria-label={`Show again ${symbol}`} onClick={() => {
                onShow(symbol);
                heading.current?.focus(); // The pressed button goes with its row.
              }}>Show again</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
