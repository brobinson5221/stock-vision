// Places one dot per stock between 0 and 1 on each axis. No imports, so node can test it.

export interface Axis {
  at: (value: number) => number;
  /** The number drawn at a position between 0 and 1. */
  value: (at: number) => number;
}

/**
 * A log axis spans every value. A linear one spans the 2nd to 98th percentile, so a few extreme
 * values sit on the edge instead of squashing the rest. Under 50 stocks that is all of them.
 */
export function axis(values: readonly number[], log: boolean): Axis {
  const sorted = [...values].sort((a, b) => a - b);
  const to = log ? Math.log10 : (value: number) => value;
  const from = log ? (value: number) => 10 ** value : (value: number) => value;
  const last = sorted.length - 1;
  const low = to(sorted[log ? 0 : Math.floor(last * 0.02)] ?? 1);
  const high = to(sorted[log ? last : Math.ceil(last * 0.98)] ?? 1);
  const span = high - low;
  return {
    at: (value) => (span ? (to(value) - low) / span : 0.5),
    value: (at) => from(low + at * span),
  };
}

export interface Dot {
  symbol: string;
  x: number;
  y: number;
  /** Positions from 0 to 1, pulled in to the edge when `beyond`. */
  left: number;
  up: number;
  beyond: boolean;
}

export function scatter(
  symbols: readonly string[],
  x: (symbol: string) => number | undefined, xLog: boolean,
  y: (symbol: string) => number | undefined, yLog: boolean,
) {
  // A log axis has no place for zero or less.
  const usable = (value: number | undefined, log: boolean): value is number =>
    value !== undefined && Number.isFinite(value) && (!log || value > 0);
  const found = symbols.flatMap((symbol) => {
    const across = x(symbol);
    const along = y(symbol);
    return usable(across, xLog) && usable(along, yLog) ? [{ symbol, x: across, y: along }] : [];
  });
  const across = axis(found.map((stock) => stock.x), xLog);
  const along = axis(found.map((stock) => stock.y), yLog);
  const inside = (at: number) => Math.min(1, Math.max(0, at));
  const dots: Dot[] = found.map((stock) => {
    const left = across.at(stock.x);
    const up = along.at(stock.y);
    // The tolerance keeps the end values themselves off the "beyond" count.
    const beyond = [left, up].some((at) => at < -1e-9 || at > 1 + 1e-9);
    return { ...stock, left: inside(left), up: inside(up), beyond };
  });
  return {
    dots, across, along,
    missing: symbols.length - dots.length,
    beyond: dots.filter((dot) => dot.beyond).length,
  };
}
