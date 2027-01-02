import { useEffect, useState } from "react";
import type { ScreenerRow } from "../screener/browse";
import { supabase } from "./client";
import { readEarnings, reportsFor, weekOf, type Earnings } from "./earnings";
import { easternDate, formatDay } from "./market";

const OLD_MS = 4 * 86_400_000;

/** Replaces the main table with this week's earnings reports. */
export default function EarningsPanel({ rows, now, reloaded, hidden }: {
  rows: readonly ScreenerRow[];
  /** The stored dates list every stock, so hidden ones are dropped here. */
  hidden: ReadonlySet<string>;
  now: number;
  /** A new object after every page reload, which fetches the dates again. */
  reloaded: object | undefined;
}) {
  // Undefined while loading, null when nothing is stored yet.
  const [earnings, setEarnings] = useState<Earnings | null>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    const done = (value: Earnings | null | undefined) => {
      if (!current) return;
      setFailed(value === undefined);
      // A failed reload keeps the dates already shown.
      if (value !== undefined) setEarnings(value);
    };
    supabase.from("private_earnings").select("from_date, to_date, rows, fetched_at").maybeSingle().then(
      (result) => done(result.error ? undefined : readEarnings(result.data)),
      () => done(undefined),
    );
    return () => {
      current = false;
    };
  }, [reloaded]);

  if (earnings === undefined) {
    return <p role="status">{failed ? "Earnings dates are unavailable right now." : "Loading earnings dates…"}</p>;
  }
  if (earnings === null) return <p role="status">Earnings dates have not been loaded yet.</p>;

  const today = easternDate(now);
  const { first, last } = weekOf(today);
  const reports = reportsFor(earnings, today, rows)?.filter((report) => !hidden.has(report.symbol)) ?? null;
  const old = now - Date.parse(earnings.fetched_at) > OLD_MS;

  return (
    <>
      <p className={old || failed ? "freshness warning" : undefined}>
        Earnings dates from Finnhub, fetched {formatDay(easternDate(Date.parse(earnings.fetched_at)))}. Finnhub does
        not say which dates companies have confirmed, so treat each one as an estimate.
        {old ? " These dates are old; the daily fetch may have stopped." : ""}
        {failed ? " They could not be refreshed just now." : ""}
      </p>
      <h3 id="earnings-heading">
        Reporting {formatDay(first)} to {formatDay(last)}{reports && ` (${reports.length})`}
      </h3>
      {!reports ? <p role="status">The stored dates do not cover this week.</p>
        : reports.length === 0 ? <p role="status">No stocks on the list are expected to report.</p> : (
          <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="earnings-heading">
            <table aria-labelledby="earnings-heading">
              <thead>
                <tr>
                  {["Symbol", "Expected date", "When", "Company", "Sector"].map((name) => (
                    <th key={name} scope="col">{name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {reports.map((report) => (
                  <tr key={`${report.symbol} ${report.date}`}>
                    <th scope="row">{report.symbol}</th>
                    <td>{formatDay(report.date)}{report.date === today ? " (today)" : ""}</td>
                    <td>{report.when}</td>
                    <td>{report.name}</td>
                    <td>{report.sector}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </>
  );
}
