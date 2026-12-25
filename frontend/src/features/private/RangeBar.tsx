import { rangePosition } from "./range.ts";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** The position as text, for the cell and the CSV export; empty with no range. */
export function rangeText(price: number | null, low: number | null, high: number | null) {
  const at = rangePosition(price, low, high);
  return at === null ? "" : `${Math.round(at * 100)}%`;
}

export default function RangeBar({ symbol, price, low, high }: {
  symbol: string;
  price: number | null;
  low: number | null;
  high: number | null;
}) {
  const at = rangePosition(price, low, high);
  if (at === null) return <>—</>;
  const ends = `52-week low ${usd.format(low!)}, high ${usd.format(high!)}`;
  const text = rangeText(price, low, high);
  return (
    <span className="range-bar" title={ends}>
      <svg width="80" height="12" role="img" aria-label={`${symbol} price is ${text} of the way up its range: ${ends}`}>
        <rect x="0" y="4" width="80" height="4" rx="2" />
        <line x1={1 + at * 78} x2={1 + at * 78} y1="0" y2="12" />
      </svg>
      {text}
    </span>
  );
}
