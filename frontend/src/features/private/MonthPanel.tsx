import { useEffect, useState } from "react";
import type { ScreenerRow } from "../screener/browse";
import { readDailyCloses, type Day } from "./backtest";
import { supabase } from "./client";
import { formatDay } from "./market";
import { findPeriodMovers } from "./months";
import type { Splits } from "./splits";
import { WeekTable } from "./WeekPanel";

/** Replaces the main table with the biggest moves over `span` calendar days. */
export default function MonthPanel({ rows, splits, sessionDate, cutoff, span, now }: {
  rows: readonly ScreenerRow[];
  splits: Splits | null | undefined;
  sessionDate: string | undefined;
  cutoff: string | undefined;
  span: 30 | 90;
  now: number;
}) {
  const [days, setDays] = useState<Day[] | null>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    const done = (next: Day[] | null) => {
      if (current) setDays(next);
    };
    supabase.from("private_daily_closes").select("session_date, cutoff, closes")
      .then((result) => done(result.error ? null : readDailyCloses(result.data)), () => done(null));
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
  const found = findPeriodMovers(rows, days, splits, sessionDate, span, now);
  if ("reason" in found) return <p role="status">{found.reason}</p>;
  const { since, up, down, leftOut } = found;
  return (
    <>
      <p>
        The biggest moves since {formatDay(since)}, from that day’s last collected price (not the official close) to
        now. Starting prices are adjusted for stock splits, but not for dividends or spin-offs.
        {leftOut > 0 && ` ${leftOut} ${leftOut === 1 ? "stock is" : "stocks are"} left out for missing prices.`}
      </p>
      <div className="gaps">
        <WeekTable id="period-up" title="Biggest gains" empty="No stock is up over this time." movers={up} />
        <WeekTable id="period-down" title="Biggest falls" empty="No stock is down over this time." movers={down} />
      </div>
    </>
  );
}
