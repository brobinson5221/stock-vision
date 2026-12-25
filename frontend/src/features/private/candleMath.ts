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

/** A round gap between price lines that gives about three of them. */
function gap(range: number) {
  const rough = range / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  return power * ([1, 2, 5].find((step) => step * power >= rough) ?? 10);
}

/** Where each candle and price line is drawn. A full session has 13 half hours, so an early day fills from the left. */
export function chart(candles: readonly Candle[], width: number, height: number) {
  if (candles.length === 0) return { drawn: [], ticks: [], slots: 13 };
  const low = Math.min(...candles.map((candle) => candle.low));
  const high = Math.max(...candles.map((candle) => candle.high));
  const every = gap(high - low || high / 100);
  const bottom = Math.floor(low / every) * every;
  const top = Math.max(Math.ceil(high / every) * every, bottom + every);
  const slots = Math.max(13, ...candles.map((candle) => candle.slot + 1));
  const step = width / slots;
  // Eight clear at each end, so a label on the first or last line is not cut.
  const y = (value: number) => Math.round((8 + (height - 16) * (1 - (value - bottom) / (top - bottom))) * 10) / 10;
  return {
    slots,
    ticks: Array.from({ length: Math.round((top - bottom) / every) + 1 }, (_, index) => {
      const value = Math.round((bottom + index * every) * 10000) / 10000;
      return { value, y: y(value) };
    }),
    drawn: candles.map((candle) => ({
      candle,
      way: candle.close > candle.open ? "rose" as const : candle.close < candle.open ? "fell" as const : "flat" as const,
      x: Math.round((candle.slot + 0.5) * step * 10) / 10,
      width: Math.round(step * 7.2) / 10,
      wickTop: y(candle.high),
      wickBottom: y(candle.low),
      top: y(Math.max(candle.open, candle.close)),
      // At least a line, so an unchanged half hour still shows.
      body: Math.max(2, Math.round(Math.abs(y(candle.open) - y(candle.close)) * 10) / 10),
      end: y(candle.close),
    })),
  };
}
