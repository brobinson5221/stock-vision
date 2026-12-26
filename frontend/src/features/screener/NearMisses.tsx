import type { RangeMetric } from "./api";
import type { NearMiss } from "./browse";
import { compactUsd } from "./StockTable";

const SHOWN = 10;
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const metrics: Record<RangeMetric, [string, (value: number) => string]> = {
  price: ["price", (value) => usd.format(value)],
  market_cap: ["market cap", (value) => compactUsd.format(value)],
  pe_ratio: ["P/E", (value) => number.format(value)],
  dividend_yield: ["dividend yield", (value) => `${number.format(value)}%`],
};

/** Stocks left out by one number filter only, so a strict number doesn't hide them. */
export default function NearMisses({ near, onSymbol }: {
  near: readonly NearMiss[];
  onSymbol?: (symbol: string) => void;
}) {
  if (near.length === 0) return null;
  return (
    <section className="near-misses" aria-labelledby="near-misses-heading">
      <h3 id="near-misses-heading">Just missed</h3>
      <p>These fail only one number filter, by 10% of its limit or less.</p>
      <ul>
        {near.slice(0, SHOWN).map(({ symbol, name, metric, edge, value, bound }) => {
          const [label, format] = metrics[metric];
          return (
            <li key={symbol}>
              {onSymbol ? (
                <button type="button" className="symbol-link" data-symbol={symbol}
                  onClick={() => onSymbol(symbol)}>{symbol}</button>
              ) : <strong>{symbol}</strong>}{" "}
              {name}: {label} {format(value)}, your {edge === "min" ? "minimum" : "maximum"} is {format(bound)}
            </li>
          );
        })}
      </ul>
      {near.length > SHOWN && <p>Showing the closest {SHOWN} of {near.length}.</p>}
    </section>
  );
}
