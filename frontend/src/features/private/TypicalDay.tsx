// The average shape of a stock's day, from the stored prices of full sessions.
import { useEffect, useState } from "react";
import { supabase } from "./client";
import { line } from "./history.ts";
import { FEWEST_DAYS, MARKS, readTypicalDay, stretches, type TypicalDay as Day } from "./typicalDayMath.ts";

const percent = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});
const WIDTH = 600;
const HEIGHT = 160;

export default function TypicalDay({ symbol, session, lastSweep }: {
  symbol: string;
  /** The session of the prices on screen: a new one may add a day. */
  session: string | undefined;
  /** True once the 3:55 PM prices are in, which makes today count. */
  lastSweep: boolean;
}) {
  // Kept with its symbol, so one stock's answer never shows under another.
  const [loaded, setLoaded] = useState<{ symbol: string; day: Day | null }>();
  useEffect(() => {
    let current = true;
    const done = (day: Day | null) => {
      if (current) setLoaded({ symbol, day });
    };
    supabase.from("private_typical_day").select("mark, days, move").eq("symbol", symbol).then(
      (result) => done(result.error ? null : readTypicalDay(result.data)),
      () => done(null),
    );
    return () => {
      current = false;
    };
  }, [symbol, session, lastSweep]);

  const day = loaded?.symbol === symbol ? loaded.day : undefined;
  return (
    <section className="stock-chart" aria-label="A typical day">
      <h4>A typical day</h4>
      {day === undefined ? <p role="status">Loading the typical day…</p>
        : day === null ? <p>The typical day is unavailable right now.</p>
        : day.days < FEWEST_DAYS ? <p>
            Not enough days yet: {day.days} full {day.days === 1 ? "day" : "days"} stored, and an average
            needs {FEWEST_DAYS}.
          </p>
        : <Shape symbol={symbol} day={day} />}
    </section>
  );
}

function Shape({ symbol, day: { days, moves } }: { symbol: string; day: Day }) {
  const { points, first } = line(moves, [], WIDTH, HEIGHT);
  const end = moves[moves.length - 1];
  const { best, worst } = stretches(moves);
  return (
    <>
      <svg className={end > 0 ? "gain" : end < 0 ? "loss" : ""} viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none" role="img"
        aria-label={`${symbol} average day: ${percent.format(end)}% from 9:35 AM to 3:55 PM`}>
        <line className="first" x1="0" x2={WIDTH} y1={first} y2={first} />
        <polyline points={points} />
      </svg>
      <p>
        Average of {days} full days, from 9:35 AM to 3:55 PM New York time: {percent.format(end)}% by the end.
        Strongest stretch {best.from} to {best.to} ({percent.format(best.move)} points), weakest {worst.from} to{" "}
        {worst.to} ({percent.format(worst.move)} points). A point is 1% of the 9:35 price. The dashed line is the 9:35 price. An average of
        this few days can easily be chance.
      </p>
      <details>
        <summary>Figures for each time</summary>
        <table>
          <thead><tr><th scope="col">Time</th><th scope="col">From 9:35</th></tr></thead>
          <tbody>
            {moves.map((move, index) => (
              <tr key={MARKS[index]}><th scope="row">{MARKS[index]}</th><td>{percent.format(move)}%</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}
