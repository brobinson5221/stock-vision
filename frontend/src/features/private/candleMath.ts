// Half-hour candles for the stock page. No imports, so node can test it.

export interface Candle {
  session_date: string;
  /** Half hours since the open. */
  slot: number;
  /** Milliseconds since the epoch. */
  starts: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

const price = (value: unknown): value is number => typeof value === "number" && value > 0;

/** Null on anything unexpected, so the page says the candles are unavailable. */
export function readCandles(rows: unknown): Candle[] | null {
  if (!Array.isArray(rows)) return null;
  const candles: Candle[] = [];
  for (const row of rows as Record<string, unknown>[]) {
    const { session_date, slot, starts_at, open, high, low, close } = row ?? {};
    const starts = Date.parse(String(starts_at));
    if (typeof session_date !== "string" || typeof slot !== "number" || !Number.isInteger(slot) || slot < 0 ||
      Number.isNaN(starts) || !price(open) || !price(high) || !price(low) || !price(close)) return null;
    candles.push({ session_date, slot, starts, open, high, low, close });
  }
  return candles.sort((a, b) => a.slot - b.slot);
}

/** Where each candle is drawn. A full session has 13 half hours, so an early day fills from the left. */
export function shapes(candles: readonly Candle[], width: number, height: number) {
  const low = Math.min(...candles.map((candle) => candle.low));
  const range = Math.max(...candles.map((candle) => candle.high)) - low;
  const step = width / Math.max(13, ...candles.map((candle) => candle.slot + 1));
  const y = (value: number) =>
    range === 0 ? height / 2 : Math.round((2 + (height - 4) * (1 - (value - low) / range)) * 10) / 10;
  return candles.map((candle) => ({
    candle,
    way: candle.close > candle.open ? "rose" as const : candle.close < candle.open ? "fell" as const : "flat" as const,
    x: Math.round((candle.slot + 0.5) * step * 10) / 10,
    width: Math.round(step * 6) / 10,
    wickTop: y(candle.high),
    wickBottom: y(candle.low),
    top: y(Math.max(candle.open, candle.close)),
    // At least a line, so an unchanged half hour still shows.
    body: Math.max(1, Math.round(Math.abs(y(candle.open) - y(candle.close)) * 10) / 10),
  }));
}
