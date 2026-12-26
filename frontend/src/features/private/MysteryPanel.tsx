import "./mystery.css";
import { useEffect, useRef, useState } from "react";
import type { ScreenerRow } from "../screener/browse";
import { useStored } from "../screener/useStored";
import { readDailyCloses, type Day } from "./backtest";
import { supabase } from "./client";
import { line } from "./history";
import { formatDay } from "./market";
import { addGuess, cleanScore, MIN_SESSIONS, MYSTERY_KEY, newRound, type Round } from "./mystery";

const percent = new Intl.NumberFormat("en-US", {
  style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero",
});
const WIDTH = 600;
const HEIGHT = 200;

/** Changes only, never prices: a price would give the stock away. */
function Chart({ values }: { values: number[] }) {
  const moved = values[values.length - 1] / values[0] - 1;
  const summary = `Ends ${percent.format(moved)} from where it starts. Highest ${
    percent.format(Math.max(...values) / values[0] - 1)}, lowest ${percent.format(Math.min(...values) / values[0] - 1)}.`;
  const { points, first, end } = line(values, [], WIDTH, HEIGHT);
  return (
    <figure className={`mystery-chart spark ${moved > 0 ? "gain" : moved < 0 ? "loss" : ""}`}>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="Mystery stock’s price line">
        <line className="first" x1="0" x2={WIDTH} y1={first} y2={first} />
        <polyline points={points} />
        <circle cx={end.x} cy={end.y} r="4" />
      </svg>
      <figcaption>{summary}</figcaption>
    </figure>
  );
}

/** Replaces the main table with a guessing game over the stored daily prices. */
export default function MysteryPanel({ rows }: { rows: readonly ScreenerRow[] }) {
  const [days, setDays] = useState<Day[] | null>();
  const [attempt, setAttempt] = useState(0);
  const [round, setRound] = useState<Round | null>(null);
  const [guess, setGuess] = useState<string>();
  const [hinted, setHinted] = useState(false);
  const [score, updateScore, saveFailed] = useStored(MYSTERY_KEY, cleanScore);
  const heading = useRef<HTMLHeadingElement>(null);
  // The first round uses the rows at the time the prices arrive; a reload must not change a round.
  const symbols = useRef<string[]>([]);
  useEffect(() => {
    symbols.current = rows.map((row) => row.symbol);
  }, [rows]);

  useEffect(() => {
    let current = true;
    const show = (next: Day[] | null) => {
      if (!current) return;
      setDays(next);
      setRound(next && newRound(next, symbols.current));
    };
    supabase.from("private_daily_closes").select("session_date, cutoff, closes").then(
      (result) => show(result.error ? null : readDailyCloses(result.data)),
      () => show(null),
    );
    return () => {
      current = false;
    };
  }, [attempt]);

  if (days === undefined) return <p role="status">Loading stored prices…</p>;
  if (days === null) {
    return (
      <>
        <p role="status">Stored daily prices are unavailable right now.</p>
        <button type="button" onClick={() => {
          setDays(undefined);
          setAttempt(attempt + 1);
        }}>Try again</button>
      </>
    );
  }
  if (!round) {
    return <p role="status">The game needs at least four stocks with {MIN_SESSIONS} stored sessions.</p>;
  }

  const bySymbol = new Map(rows.map((row) => [row.symbol, row]));
  const named = (symbol: string) => `${symbol} · ${bySymbol.get(symbol)?.name ?? symbol}`;

  return (
    <section className="mystery" aria-labelledby="mystery-heading">
      <h3 id="mystery-heading" ref={heading} tabIndex={-1}>Which stock is this?</h3>
      <p>
        Its last collected price of each of {round.values.length} stored sessions, {formatDay(round.from)} to{" "}
        {formatDay(round.to)}. The dashed line is where it starts.
      </p>
      <Chart values={round.values} />
      {hinted
        ? <p role="status">Sector: {bySymbol.get(round.symbol)?.sector ?? "unknown"}</p>
        : <button type="button" onClick={() => setHinted(true)}>Show its sector</button>}
      <ul className="mystery-choices">
        {round.choices.map((symbol) => (
          <li key={symbol}>
            {/* aria-disabled keeps keyboard focus on the pressed answer. */}
            <button type="button" aria-disabled={guess !== undefined} onClick={() => {
              if (guess !== undefined) return;
              setGuess(symbol);
              updateScore((current) => addGuess(current, symbol === round.symbol));
            }}>
              {named(symbol)}
              {guess !== undefined && symbol === round.symbol && <b> ✓ Answer</b>}
              {guess === symbol && symbol !== round.symbol && <b> ✗ Your guess</b>}
            </button>
          </li>
        ))}
      </ul>
      <p role="status">
        {guess === undefined ? "" : guess === round.symbol ? "Right!" : `Not this time. It was ${named(round.symbol)}.`}
      </p>
      {guess !== undefined && (
        <button type="button" onClick={() => {
          setRound(newRound(days, symbols.current, round.symbol));
          setGuess(undefined);
          setHinted(false);
          heading.current?.focus();
        }}>Next chart</button>
      )}
      <p>
        Score: {score.right} of {score.played} right. Streak {score.streak}, best {score.best}. Kept in this browser.
      </p>
      {saveFailed && <p role="alert">This browser wouldn't save your score.</p>}
    </section>
  );
}
