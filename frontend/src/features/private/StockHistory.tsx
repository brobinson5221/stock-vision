// The stored sessions of one stock, with marks for the owner's notes and the alerts that went off.
import { useEffect, useState } from "react";
import type { JournalEntry } from "../screener/journal";
import { useStored } from "../screener/useStored";
import { cleanNoteDays, cleanNotes, NOTE_DAYS_KEY, NOTES_KEY } from "../screener/watchlist";
import AfterMovesSection from "./AfterMovesSection";
import { readDailyCloses, type Day } from "./backtest";
import { marksFor, readAlertLog, sessionAt, type Alert, type Mark } from "./chartMarks.ts";
import { supabase } from "./client";
import { change, line } from "./history.ts";
import { formatDay } from "./market.ts";
import { Moved } from "./Moved";
import type { Splits } from "./splits";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const WIDTH = 600;
const HEIGHT = 160;
const SIGN = { note: "●", alert: "▲" } as const;

/** Every stock's close for each stored session: undefined while loading, null if unreadable. */
function useCloses(cutoff: string | undefined): Day[] | null | undefined {
  const [days, setDays] = useState<Day[] | null>();
  useEffect(() => {
    let current = true;
    // A failed reload keeps the line already shown.
    const done = (next: Day[] | null) => {
      if (current) setDays((shown) => next ?? shown ?? null);
    };
    supabase.from("private_daily_closes").select("session_date, cutoff, closes").then(
      (result) => done(result.error ? null : readDailyCloses(result.data)),
      () => done(null),
    );
    return () => {
      current = false;
    };
  }, [cutoff]);
  return days;
}

/** This stock's and its sector's delivered alerts: undefined while loading, null if unreadable. */
function useAlerts(symbol: string, sector: string, cutoff: string | undefined): Alert[] | null | undefined {
  // Kept with its stock, so one stock's answer never shows under another.
  const [loaded, setLoaded] = useState<{ symbol: string; alerts: Alert[] | null }>();
  useEffect(() => {
    let current = true;
    const done = (alerts: Alert[] | null) => {
      if (current) setLoaded((shown) => ({ symbol, alerts: alerts ?? (shown?.symbol === symbol ? shown.alerts : null) }));
    };
    supabase.from("private_alert_log").select("subject, side, level, day").in("subject", [symbol, sector])
      .order("day", { ascending: false }).limit(500).then(
        (result) => {
          // No such view: the alert log migration is not applied, so there is nothing to mark.
          const missing = result.error?.code === "PGRST205" || result.error?.code === "42P01";
          done(missing ? [] : result.error ? null : readAlertLog(result.data));
        },
        () => done(null),
      );
    return () => {
      current = false;
    };
  }, [symbol, sector, cutoff]);
  return loaded?.symbol === symbol ? loaded.alerts : undefined;
}

export default function StockHistory({ symbol, sector, cutoff, journal, splits, now }: {
  symbol: string;
  sector: string;
  /** The sweep of the prices on screen; a new one reads the closes and alerts again. */
  cutoff: string | undefined;
  journal: readonly JournalEntry[];
  /** Null or undefined when the split list could not be read or was never loaded. */
  splits: Splits | null | undefined;
  now: number;
}) {
  const days = useCloses(cutoff);
  const alerts = useAlerts(symbol, sector, cutoff);
  const [notes] = useStored(NOTES_KEY, cleanNotes);
  const [noteDays] = useStored(NOTE_DAYS_KEY, cleanNoteDays);
  const points = (days ?? []).flatMap((day) => {
    const close = day.closes.get(symbol);
    return close === undefined ? [] : [{ session: day.session_date, close }];
  });
  const sessions = points.map((point) => point.session);
  const values = points.map((point) => point.close);
  const drawn = values.length > 1 ? line(values, [], WIDTH, HEIGHT) : undefined;
  const moved = change(values) ?? 0;
  const marks = marksFor({ symbol, sector, journal, notes, noteDays, alerts: alerts ?? [] });
  const at = drawn?.points.split(" ").map((point) => point.split(",").map(Number)) ?? [];
  // One sign of each kind per charted session, however many marks share it.
  const signs = new Map<string, { kind: Mark["kind"]; x: number; y: number }>();
  for (const { day, kind } of drawn ? marks : []) {
    const index = sessionAt(sessions, day);
    if (index >= 0) signs.set(`${kind} ${index}`, { kind, x: at[index][0], y: at[index][1] });
  }
  return (
    <>
    <section className="stock-chart" aria-label="Daily history">
      <h4>Daily history{drawn && <> <Moved percent={moved} /></>}</h4>
      {days === undefined ? <p role="status">Loading daily prices…</p>
        : days === null ? <p>Daily prices are unavailable right now.</p>
        : drawn ? <>
          <div className="mark-plot">
            <svg className={moved > 0 ? "gain" : moved < 0 ? "loss" : ""} viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
              preserveAspectRatio="none" role="img"
              aria-label={`${symbol} price over ${sessions.length} stored sessions. Any notes and alerts are listed below.`}>
              <line className="first" x1="0" x2={WIDTH} y1={drawn.first} y2={drawn.first} />
              <polyline points={drawn.points} />
            </svg>
            {[...signs].map(([key, { kind, x, y }]) => (
              <span key={key} className={`mark ${kind}`} aria-hidden="true"
                style={{ left: `${(x / WIDTH) * 100}%`, top: `${(y / HEIGHT) * 100}%` }}>
                {SIGN[kind]}
              </span>
            ))}
          </div>
          <p>
            {sessions.length} sessions, {formatDay(sessions[0])} to {formatDay(sessions[sessions.length - 1])}. Each
            point is that session's last collected price. Low {usd.format(Math.min(...values))} · High{" "}
            {usd.format(Math.max(...values))}
          </p>
        </> : <p>Not enough daily prices to draw a line yet.</p>}
      {alerts === null && <p role="alert">Alert marks are unavailable right now.</p>}
      {marks.length === 0 ? <p>No dated notes or alerts for this stock yet.</p> : (
        <ul className="mark-list" aria-label={`Notes and alerts for ${symbol}`}>
          {marks.map(({ day, kind, text }, index) => (
            <li key={index}>
              <span aria-hidden="true">{SIGN[kind]} </span>
              {formatDay(day)}: {text}
              {drawn && sessionAt(sessions, day) < 0 && " (before the chart starts)"}
            </li>
          ))}
        </ul>
      )}
    </section>
    {days && <AfterMovesSection symbol={symbol} days={days} splits={splits} now={now} shown={cutoff} />}
    </>
  );
}
