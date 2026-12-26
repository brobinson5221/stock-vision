import type { RangeBound, RangeMetric, StockQuery } from "./api";

const metrics = [
  ["price", "Price (USD)"],
  ["market_cap", "Market cap (USD)"],
  ["pe_ratio", "P/E ratio"],
  ["dividend_yield", "Dividend yield (%)"],
] as const satisfies ReadonlyArray<readonly [RangeMetric, string]>;

export default function RangeFilters({ ranges, invalid, priceOnly, onChange }: {
  /** Hides the market cap, P/E and dividend filters on screens without those columns. */
  priceOnly?: boolean;
  ranges: StockQuery["ranges"];
  invalid: boolean;
  onChange: (bound: RangeBound, value: string) => void;
}) {
  return (
    <div className="stock-filters">
        {metrics.slice(0, priceOnly ? 1 : undefined).map(([metric, label]) => (
          <fieldset className="stock-range" key={metric}>
            <legend>{label}</legend>
            <div className="stock-range-bounds">
              {(["min", "max"] as const).map((edge) => {
                const bound: RangeBound = `${edge}_${metric}`;
                const id = `stock-${bound}`;
                return (
                  <div key={bound}>
                    <label htmlFor={id}>{edge === "min" ? "Minimum" : "Maximum"}</label>
                    <input id={id} type="text" inputMode={metric === "price" ? "decimal" : "text"}
                      placeholder={metric === "market_cap" ? (edge === "min" ? "e.g. 500B" : "e.g. 1.5T") : undefined}
                      value={ranges[bound] ?? ""}
                      aria-describedby={invalid ? "stock-range-error" : undefined}
                      onChange={(event) => onChange(bound, event.target.value)} />
                  </div>
                );
              })}
            </div>
          </fieldset>
        ))}
    </div>
  );
}
