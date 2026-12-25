import { useEffect, useState } from "react";
import type { ScreenerRow } from "../screener/browse";
import { cleanFilters, FILTERS_KEY } from "../screener/filters";
import { useStored } from "../screener/useStored";
import { backtest, readDailyCloses, type Day, type Screen } from "./backtest";
import { supabase } from "./client";
import { formatDay, formatTime } from "./market";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", {
  style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

const tone = (value: number) => (value > 0 ? "gain" : value < 0 ? "loss" : "");
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const when = (day: Day) => `${formatDay(day.session_date)} ${formatTime(day.cutoff)}`;

/** Replaces the main table with what a screen's picks did afterwards. */
export default function BacktestPanel({ rows, cutoff }: {
  rows: readonly ScreenerRow[];
  /** A new sweep fetches the closes again. */
  cutoff: string | undefined;
}) {
  const [days, setDays] = useState<Day[] | null>();
  const [attempt, setAttempt] = useState(0);
  const [filters] = useStored(FILTERS_KEY, cleanFilters);
  const [choice, setChoice] = useState("gainers");
  const [picked, setPicked] = useState("");

  useEffect(() => {
    let current = true;
    supabase.from("private_daily_closes").select("session_date, cutoff, closes").then(
      (result) => {
        if (current) setDays(result.error ? null : readDailyCloses(result.data));
      },
      () => {
        if (current) setDays(null);
      },
    );
    return () => {
      current = false;
    };
  }, [cutoff, attempt]);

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

  const saved = filters.find(({ name }) => `saved:${name}` === choice);
  const screen: Screen = saved ?? (choice === "losers" ? "losers" : "gainers");
  // Movers need the session before the picked one.
  const first = saved ? 0 : 1;
  const starts = days.slice(first, -1);
  if (days.length < 2) return <p role="status">At least two stored sessions are needed.</p>;
  const chosen = days.findIndex(({ session_date }) => session_date === picked);
  const start = chosen >= first ? chosen : first;
  const result = backtest(screen, rows, days, start);

  return (
    <div className="backtest">
      <div className="stock-filters">
        <div>
          <label htmlFor="backtest-screen">Screen</label>
          <select id="backtest-screen" value={saved ? choice : screen as string}
            onChange={(event) => setChoice(event.target.value)}>
            <option value="gainers">Day’s 20 biggest gainers</option>
            <option value="losers">Day’s 20 biggest losers</option>
            {filters.map(({ name }) => <option key={name} value={`saved:${name}`}>Saved filter: {name}</option>)}
          </select>
        </div>
        {starts.length > 0 && (
          <div>
            <label htmlFor="backtest-day">Picked on</label>
            <select id="backtest-day" value={days[start].session_date} onChange={(event) => setPicked(event.target.value)}>
              {starts.map(({ session_date }) => <option key={session_date} value={session_date}>{formatDay(session_date)}</option>)}
            </select>
          </div>
        )}
      </div>
      {"reason" in result ? <p role="status">{result.reason}</p> : <>
        <p role="status">
          {plural(result.picks.length, "stock")} changed{" "}
          <strong className={tone(result.average)}>{percent.format(result.average)}</strong> on average; {result.rose} rose.
          All stocks changed <span className={tone(result.market)}>{percent.format(result.market)}</span>.
        </p>
        <p className="freshness warning">
          This covers {plural(result.sessions, "session")}. A few sessions prove little.
        </p>
        <p>
          From {when(result.from)} to {when(result.to)}, using each session’s last collected price, not the official close.
          {result.missing > 0 && ` ${plural(result.missing, "pick")} had no latest price and ${result.missing === 1 ? "is" : "are"} left out.`}
          {" "}Uses today’s stock list and sectors. No fees or dividends, and a split shows as a large move.
        </p>
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Backtest picks">
          <table aria-label="Backtest picks">
            <thead>
              <tr>
                {["Symbol", "Change", "Price then", "Latest"].map((name, index) => (
                  <th key={name} scope="col" className={index ? "numeric" : undefined}>{name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.picks.map((pick) => (
                <tr key={pick.symbol}>
                  <th scope="row">{pick.symbol}</th>
                  <td className={`numeric ${tone(pick.change)}`}>{percent.format(pick.change)}</td>
                  <td className="numeric">{usd.format(pick.then)}</td>
                  <td className="numeric">{usd.format(pick.latest)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>}
    </div>
  );
}
