// The latest session in half-hour candles, from the collected five-minute prices.
import { useEffect, useState } from "react";
import { readCandles, shapes, type Candle } from "./candleMath.ts";
import { supabase } from "./client";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const time = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", hour: "numeric", minute: "2-digit",
});
const WIDTH = 600;
const HEIGHT = 160;

export default function Candles({ symbol, session, cutoff }: {
  symbol: string;
  /** The session and sweep of the prices on screen. */
  session: string | undefined;
  cutoff: string | undefined;
}) {
  // Kept with its symbol, so one stock's answer never shows under another.
  const [loaded, setLoaded] = useState<{ symbol: string; candles: Candle[] | null }>();
  useEffect(() => {
    let current = true;
    const done = (candles: Candle[] | null) => {
      if (current) setLoaded({ symbol, candles });
    };
    supabase.from("private_day_candles").select("session_date, slot, starts_at, open, high, low, close")
      .eq("symbol", symbol).then(
        (result) => done(result.error ? null : readCandles(result.data)),
        () => done(null),
      );
    return () => {
      current = false;
    };
  }, [symbol, cutoff]);

  const candles = loaded?.symbol === symbol ? loaded.candles : undefined;
  // Candles from another session than the shown prices would not be "today".
  const drawn = shapes(candles?.filter((candle) => candle.session_date === session) ?? [], WIDTH, HEIGHT);
  const count = (way: string) => drawn.filter((shape) => shape.way === way).length;
  return (
    <section className="stock-chart" aria-label="Half-hour candles">
      <h4>Half-hour candles</h4>
      {candles === undefined ? <p role="status">Loading candles…</p>
        : candles === null ? <p>Candles are unavailable right now.</p>
        : drawn.length === 0 ? <p>No candles to show.</p>
        : <>
          <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" role="img"
            aria-label={`${symbol} half-hour candles: ${count("rose")} rose, ${count("fell")} fell, ${count("flat")} unchanged`}>
            {drawn.map(({ candle, way, x, width, wickTop, wickBottom, top, body }) => (
              <g key={candle.slot} className={`candle ${way === "rose" ? "gain rose" : way === "fell" ? "loss fell" : ""}`}>
                <title>
                  {`${time.format(candle.starts)} ET, ${way}: open ${usd.format(candle.open)}, high ${usd.format(candle.high)}, low ${usd.format(candle.low)}, close ${usd.format(candle.close)}`}
                </title>
                <line x1={x} x2={x} y1={wickTop} y2={wickBottom} />
                <rect x={x - width / 2} y={top} width={width} height={body} />
              </g>
            ))}
          </svg>
          <p>
            Each candle is 30 minutes of the latest session, from {time.format(drawn[0].candle.starts)} ET.
            A hollow candle rose and a filled one fell. Open, high, low and close come from the collected
            five-minute prices, not the exchange's figures.
          </p>
        </>}
    </section>
  );
}
