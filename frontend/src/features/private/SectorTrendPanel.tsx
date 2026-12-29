import { useEffect, useState } from "react";
import type { ScreenerRow } from "../screener/browse";
import { readDailyCloses, type Day } from "./backtest";
import { supabase } from "./client";
import { formatDay } from "./market";
import { SPAN, sectorTrends, type Trend } from "./sectorTrend";
import type { Splits } from "./splits";

const percent = new Intl.NumberFormat("en-US", {
  style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});
const points = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

const tone = (value: number) => (value > 0 ? "gain" : value < 0 ? "loss" : "");

function TrendRow({ name, trend }: { name: string; trend: Trend }) {
  const { earlier, latest, difference } = trend;
  return (
    <tr>
      <th scope="row">{name}</th>
      <td className={`numeric ${tone(earlier)}`}>{percent.format(earlier)}</td>
      <td className={`numeric ${tone(latest)}`}>{percent.format(latest)}</td>
      <td className="numeric">{points.format(difference)}</td>
      <td>{difference > 0 ? "▲ Speeding up" : difference < 0 ? "▼ Fading" : "No change"}</td>
    </tr>
  );
}

/** Replaces the main table with which sectors are speeding up or fading over several weeks. */
export default function SectorTrendPanel({ rows, session, cutoff, splits }: {
  rows: readonly ScreenerRow[];
  session: string | undefined;
  /** A new sweep fetches the closes again. */
  cutoff: string | undefined;
  splits: Splits | null | undefined;
}) {
  const [days, setDays] = useState<Day[] | null>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    const done = (next: Day[] | null) => {
      if (current) setDays(next);
    };
    // The shown session, which may be unfinished, and the 21 before it.
    supabase.from("private_daily_closes").select("session_date, cutoff, closes")
      .order("session_date", { ascending: false }).limit(2 * SPAN + 2)
      .then((result) => done(result.error ? null : readDailyCloses(result.data)), () => done(null));
    return () => {
      current = false;
    };
  }, [cutoff, attempt]);

  if (!session) return <p role="status">No private snapshot has been published yet.</p>;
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
  const found = sectorTrends(rows, days, session, splits);
  if ("reason" in found) return <p role="status">{found.reason}</p>;
  const { start, middle, end, sectors, market } = found;
  return (
    <>
      <p>
        Each sector's median stock change over the {SPAN} sessions to {formatDay(end)}, beside the {SPAN} before
        that. “Speeding up” means the latest {SPAN} did better than the earlier ones, even if both fell. Prices
        are each day's last collected price, not official closes, and dividends are not counted.
      </p>
      {!splits && <p className="freshness warning">
        Stock split records are unavailable, so a split in these weeks is not adjusted.
      </p>}
      <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="sector-trend-title">
        <table aria-labelledby="sector-trend-title">
          <caption id="sector-trend-title">Sector trends</caption>
          <thead>
            <tr>
              <th scope="col">Sector</th>
              <th scope="col" className="numeric">{formatDay(start)} to {formatDay(middle)}</th>
              <th scope="col" className="numeric">{formatDay(middle)} to {formatDay(end)}</th>
              <th scope="col" className="numeric">Difference (points)</th>
              <th scope="col">Direction</th>
            </tr>
          </thead>
          <tbody>
            {sectors.map((trend) => <TrendRow key={trend.sector} name={trend.sector} trend={trend} />)}
          </tbody>
          {market && <tfoot><TrendRow name="All stocks" trend={market} /></tfoot>}
        </table>
      </div>
    </>
  );
}
