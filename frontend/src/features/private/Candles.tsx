// The latest session in half-hour candles, from the collected five-minute prices.
import { useEffect, useState } from "react";
import { chart, readCandles, type Candle } from "./candleMath.ts";
import { supabase } from "./client";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const time = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", hour: "numeric", minute: "2-digit",
});
const WIDTH = 600;
const HEIGHT = 224;
const HALF_HOUR = 1_800_000;
const percent = (value: number, of: number) => `${(value / of) * 100}%`;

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
  const { drawn, ticks, slots } = chart(candles?.filter((candle) => candle.session_date === session) ?? [], WIDTH, HEIGHT);
  const count = (way: string) => drawn.filter((shape) => shape.way === way).length;
  const last = drawn.at(-1);
  return (
    <section className="stock-chart" aria-label="Half-hour candles">
      <h4>Half-hour candles</h4>
      {candles === undefined ? <p role="status">Loading candles…</p>
        : candles === null ? <p>Candles are unavailable right now.</p>
        : drawn.length === 0 ? <p>No candles to show.</p>
        : <>
          <div className="candle-panel">
            <div className="candle-plot">
              <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" role="img"
                aria-label={`${symbol} half-hour candles: ${count("rose")} rose, ${count("fell")} fell, ${count("flat")} unchanged, latest ${usd.format(last!.candle.close)}`}>
                {ticks.map(({ value, y }) => <line key={value} className="grid" x1="0" x2={WIDTH} y1={y} y2={y} />)}
                {drawn.map(({ candle, way, x, width, wickTop, wickBottom, top, body }) => (
                  <g key={candle.slot} className={`candle ${way === "rose" ? "gain rose" : way === "fell" ? "loss fell" : ""}`}>
                    <title>
                      {`${time.format(candle.starts)} ET, ${way}: open ${usd.format(candle.open)}, high ${usd.format(candle.high)}, low ${usd.format(candle.low)}, close ${usd.format(candle.close)}`}
                    </title>
                    <line x1={x} x2={x} y1={wickTop} y2={wickBottom} />
                    <rect x={x - width / 2} y={top} width={width} height={body} rx="2" />
                  </g>
                ))}
              </svg>
              <div aria-hidden="true">
                {/* A price line under the latest price's tag keeps its line but not its label. */}
                {ticks.filter(({ y }) => Math.abs(y - last!.end) > 18).map(({ value, y }) => (
                  <span key={value} className="candle-price" style={{ top: percent(y, HEIGHT) }}>{usd.format(value)}</span>
                ))}
                <span className={`candle-price now ${last!.way}`} style={{ top: percent(last!.end, HEIGHT) }}>
                  {usd.format(last!.candle.close)}
                </span>
              </div>
            </div>
            <div className="candle-times" aria-hidden="true">
              {[0, 3, 6, 9, 12].map((slot) => (
                <span key={slot} style={{ left: percent(slot + 0.5, slots) }}>
                  {time.format(drawn[0].candle.starts + (slot - drawn[0].candle.slot) * HALF_HOUR).replace(/\s?[AP]M$/, "")}
                </span>
              ))}
            </div>
          </div>
          <p>
            Each candle is 30 minutes of the latest session, from {time.format(drawn[0].candle.starts)} ET.
            A hollow candle rose and a filled one fell. Open, high, low and close come from the collected
            five-minute prices, not the exchange's figures.
          </p>
        </>}
    </section>
  );
}
