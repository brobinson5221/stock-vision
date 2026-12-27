import "./guesses.css";
import { useEffect, useRef, useState } from "react";
import type { ScreenerRow } from "../screener/browse";
import { useStored } from "../screener/useStored";
import { readDailyCloses } from "./backtest";
import { supabase } from "./client";
import { addGuess, cleanGuesses, GUESSES_KEY, guessId, nextSession, score, SETTLE, settle } from "./guesses";
import { formatDay, previousSession, sessionOn } from "./market";

const SHOWN = 50;
const percent = new Intl.NumberFormat("en-US", {
  style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});
const way = (up: boolean) => (up ? "Up" : "Down");

/** Replaces the main table with picks of which way a stock will close, and how often they were right. */
export default function GuessPanel({ rows, now, cutoff }: {
  rows: readonly ScreenerRow[];
  now: number;
  /** A new sweep looks for new closing prices again. */
  cutoff: string | undefined;
}) {
  const [guesses, update, saveFailed] = useStored(GUESSES_KEY, cleanGuesses);
  const [failed, setFailed] = useState(false);
  // When the closing prices on hand were read; 0 before any arrive.
  const [checked, setChecked] = useState(0);
  const [symbol, setSymbol] = useState("");
  const [message, setMessage] = useState("");
  const input = useRef<HTMLInputElement>(null);
  // Closing prices are only fetched while a pick's session has ended without them.
  const waiting = Object.entries(guesses).some(([id, { change }]) => {
    const session = sessionOn(id.split(" ")[1]);
    return change === undefined && session !== null && session !== "unavailable" && session.close + SETTLE < now;
  });

  useEffect(() => {
    if (!waiting) return;
    let current = true;
    const fetched = Date.now();
    supabase.from("private_daily_closes").select("session_date, cutoff, closes").then((result) => {
      if (!current) return;
      const days = result.error ? null : readDailyCloses(result.data);
      setFailed(!days);
      if (!days) return;
      update((saved) => settle(saved, days, fetched));
      setChecked(fetched);
    }, () => {
      if (current) setFailed(true);
    });
    return () => {
      current = false;
    };
  }, [waiting, cutoff, update]);

  const target = nextSession(now);
  const before = target && previousSession(target.date);

  function pick(up: boolean) {
    let ticker = symbol.trim().toUpperCase();
    // Other sites write share classes as BRK-B or BRK/B.
    if (!rows.some((row) => row.symbol === ticker)) ticker = ticker.replace(/[-/]/, ".");
    // The session is read at the press, in case the market opened since the page last drew.
    const session = nextSession(Date.now());
    if (!rows.some((row) => row.symbol === ticker)) setMessage("Type a ticker from the list first.");
    else if (session) {
      update((saved) => addGuess(saved, ticker, session.date, up));
      setMessage(`Picked ${ticker} ${way(up).toLowerCase()} for ${formatDay(session.date)}.`);
      setSymbol("");
    }
    input.current?.focus();
  }

  const all = Object.entries(guesses)
    .map(([id, guess]) => ({ id, symbol: id.split(" ")[0], date: id.split(" ")[1], ...guess }))
    .sort((a, b) => b.date.localeCompare(a.date) || a.symbol.localeCompare(b.symbol));
  const open = all.filter((guess) => guess.change === undefined);
  const results = all.filter((guess) => guess.change !== undefined);
  const { right, counted, flat } = score(guesses);

  return (
    <section className="guesses" aria-labelledby="guesses-heading">
      <h3 id="guesses-heading">Up or down?</h3>
      {target && before ? <>
        <p>
          Pick whether a stock will end {formatDay(target.date)} higher or lower than it ended{" "}
          {formatDay(before.date)}. You can change or remove a pick until the market opens that day.
        </p>
        <form onSubmit={(event) => event.preventDefault()}>
          <label htmlFor="guess-symbol">Ticker</label>
          <input id="guess-symbol" ref={input} list="guess-symbols" autoComplete="off" value={symbol}
            onChange={(event) => setSymbol(event.target.value)} />
          <datalist id="guess-symbols">
            {rows.map((row) => <option key={row.symbol} value={row.symbol}>{row.name}</option>)}
          </datalist>
          <span className="guess-buttons">
            <button type="button" onClick={() => pick(true)}>Up</button>
            <button type="button" onClick={() => pick(false)}>Down</button>
          </span>
        </form>
      </> : <p>The market calendar doesn’t cover the next session, so no new pick can be made.</p>}
      <p role="status">{message}</p>
      <p>
        <strong>
          {counted ? `Right ${right} of ${counted} (${Math.round(100 * right / counted)}%).` : "No picks scored yet."}
        </strong>
        {flat > 0 && ` ${flat} ended unchanged and ${flat === 1 ? "isn’t" : "aren’t"} counted.`}
        {" "}Scored from each day’s last collected price when you open this view. Kept in this browser.
      </p>
      {saveFailed && <p role="alert">This browser wouldn't save your picks.</p>}
      {failed && waiting && <p role="status">Closing prices are unavailable right now.</p>}

      {open.length > 0 && <>
        <h4 id="guess-open">Waiting ({open.length})</h4>
        <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="guess-open">
          <table aria-labelledby="guess-open">
            <thead>
              <tr>{["Symbol", "Day", "Pick", "Status"].map((name) => <th key={name} scope="col">{name}</th>)}</tr>
            </thead>
            <tbody>
              {open.map((guess) => {
                const session = sessionOn(guess.date);
                const known = session !== null && session !== "unavailable";
                const locked = known && now >= session.open;
                // Removable after the close only once stored prices were read and could not score it.
                const unscored = known && checked > session.close + SETTLE;
                return (
                  <tr key={guess.id}>
                    <th scope="row">{guess.symbol}</th>
                    <td>{formatDay(guess.date)}</td>
                    <td>{way(guess.up)}</td>
                    <td>
                      {unscored ? "No closing price stored " : locked ? "Waiting for the close" : "Open "}
                      {/* A pick whose price never arrives can still be cleared away: it never counts. */}
                      {(!locked || unscored) && <button type="button" onClick={() => {
                        // The market may have opened since the page last drew.
                        if (!unscored && known && Date.now() >= session.open) {
                          setMessage(`The market has opened, so the ${guess.symbol} pick is locked.`);
                          input.current?.focus();
                          return;
                        }
                        update((saved) => {
                          const next = { ...saved };
                          delete next[guessId(guess.symbol, guess.date)];
                          return next;
                        });
                        setMessage(`Removed the ${guess.symbol} pick.`);
                        input.current?.focus();
                      }}>Remove<span className="visually-hidden"> {guess.symbol} {formatDay(guess.date)}</span></button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </>}

      {results.length > 0 && <>
        <h4 id="guess-results">
          Results{results.length > SHOWN && ` (newest ${SHOWN} of ${results.length})`}
        </h4>
        <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="guess-results">
          <table aria-labelledby="guess-results">
            <thead>
              <tr>{["Symbol", "Day", "Pick", "Moved", "Result"].map((name) => <th key={name} scope="col">{name}</th>)}</tr>
            </thead>
            <tbody>
              {results.slice(0, SHOWN).map(({ id, symbol: ticker, date, up, change }) => (
                <tr key={id}>
                  <th scope="row">{ticker}</th>
                  <td>{formatDay(date)}</td>
                  <td>{way(up)}</td>
                  <td>{percent.format(change!)}</td>
                  <td>{change === 0 ? "Unchanged" : change! > 0 === up ? "✓ Right" : "✗ Wrong"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>}
    </section>
  );
}
