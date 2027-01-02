import { useState } from "react";
import type { ScreenerRow } from "../screener/browse";
import { cleanFilters, FILTERS_KEY } from "../screener/filters";
import { useStored } from "../screener/useStored";
import { backtest, usableSplits, verdict, type Backtest, type Day, type Screen } from "./backtest";
import { formatDay, formatTime } from "./market";
import type { Splits } from "./splits";
import { usd, percent, tone } from "../screener/format";
import ClosesUnavailable from "./ClosesUnavailable";
import ScreenScores from "./ScreenScores";
import { useViewCloses } from "./useCloses";

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const when = (day: Day) => `${formatDay(day.session_date)} ${formatTime(day.cutoff)}`;
const MOVERS = [["gainers", "Day’s 20 biggest gainers"], ["losers", "Day’s 20 biggest losers"]] as const;

/** One screen's result; `name` is set when two are shown. */
function Outcome({ result, name, restated }: { result: Backtest; name?: string; restated: boolean }) {
  const label = name ? `Backtest picks: ${name}` : "Backtest picks";
  return (
    <>
      {name && <h3>{name}</h3>}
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
          {" "}Uses today’s stock list and sectors. No fees or dividends, {restated
            ? "and earlier prices are restated for stock splits."
            : "and a split shows as a large move."}
        </p>
        <div className="table-scroll" tabIndex={0} role="region" aria-label={label}>
          <table aria-label={label}>
            <thead>
              <tr>
                {["Symbol", "Change", "Price then", "Latest"].map((heading, index) => (
                  <th key={heading} scope="col" className={index ? "numeric" : undefined}>{heading}</th>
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
    </>
  );
}

/** Replaces the main table with what a screen's picks did afterwards, alone or beside a second screen's. */
export default function BacktestPanel({ rows, cutoff, splits, now }: {
  rows: readonly ScreenerRow[];
  /** A new sweep fetches the closes again. */
  cutoff: string | undefined;
  splits: Splits | null | undefined;
  now: number;
}) {
  const { days, retry } = useViewCloses(cutoff);
  const [filters] = useStored(FILTERS_KEY, cleanFilters);
  const [choice, setChoice] = useState("gainers");
  const [other, setOther] = useState("");
  const [picked, setPicked] = useState("");

  if (days === undefined) return <p role="status">Loading stored prices…</p>;
  if (days === null) return <ClosesUnavailable retry={retry} />;
  if (days.length < 2) return <p role="status">At least two stored sessions are needed.</p>;

  const options: { value: string; label: string; screen: Screen }[] = [
    ...MOVERS.map(([value, label]) => ({ value, label, screen: value })),
    ...filters.map((filter) => ({ value: `saved:${filter.name}`, label: `Saved filter: ${filter.name}`, screen: filter })),
  ];
  const main = options.find(({ value }) => value === choice) ?? options[0];
  const versus = options.find(({ value }) => value === other && value !== main.value);
  // Movers need the session before the picked one, and both screens are picked on the same day.
  const first = [main, versus].some((option) => typeof option?.screen === "string") ? 1 : 0;
  const starts = days.slice(first, -1);
  const chosen = days.findIndex(({ session_date }) => session_date === picked);
  const start = chosen >= first ? chosen : first;
  const checked = usableSplits(splits, days[Math.max(start - first, 0)]?.session_date ?? "", now);
  const run = (screen: Screen) => backtest(screen, rows, days, start, checked);
  const result = run(main.screen);
  const second = versus && run(versus.screen);
  const list = options.map(({ value, label }) => <option key={value} value={value}>{label}</option>);

  return (
    <div className="backtest">
      <ScreenScores filters={filters} rows={rows} days={days} splits={splits} now={now} />
      <h3>Try one screen on a picked day</h3>
      <div className="stock-filters">
        <div>
          <label htmlFor="backtest-screen">Screen</label>
          <select id="backtest-screen" value={main.value} onChange={(event) => setChoice(event.target.value)}>
            {list}
          </select>
        </div>
        <div>
          <label htmlFor="backtest-compare">Compare with</label>
          <select id="backtest-compare" value={versus?.value ?? ""} onChange={(event) => setOther(event.target.value)}>
            <option value="">Nothing</option>
            {list.filter((option) => option.key !== main.value)}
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
      {versus && second ? <>
        <p role="status"><strong>{verdict(result, second, [main.label, versus.label], checked !== undefined)}</strong></p>
        <Outcome result={result} name={main.label} restated={checked !== undefined} />
        <Outcome result={second} name={versus.label} restated={checked !== undefined} />
      </> : <Outcome result={result} restated={checked !== undefined} />}
    </div>
  );
}
