import { useEffect, useState } from "react";
import type { ScreenerRow } from "../screener/browse";
import { supabase } from "./client";
import type { PrivateSnapshot } from "./data";
import { formatDay, formatTime } from "./market";
import { findSurges, MIN_DAYS, readVolumeMarks, type VolumeMark } from "./surge";
import { formatVolume } from "./volume";

/** The newest half-hour totals of one session, beside the same time on the sessions before it. */
async function loadMarks(sessionDate: string, cutoff: string): Promise<VolumeMark[] | null> {
  try {
    // Never a later sweep's total than the shown prices.
    const newest = await supabase.from("private_volume_marks").select("mark")
      .eq("session_date", sessionDate).lte("cutoff", cutoff).order("mark", { ascending: false }).limit(1);
    if (newest.error) return null;
    const mark = (newest.data as { mark?: unknown }[])[0]?.mark;
    if (typeof mark !== "string") return [];
    const { data, error } = await supabase.from("private_volume_marks").select("session_date, cutoff, volumes")
      .eq("mark", mark).lte("session_date", sessionDate).order("session_date", { ascending: false }).limit(30);
    return error ? null : readVolumeMarks(data);
  } catch {
    return null;
  }
}

/** Replaces the main table with the stocks trading far more than usual. */
export default function SurgePanel({ rows, snapshot, reloaded }: {
  rows: readonly ScreenerRow[];
  snapshot: PrivateSnapshot | null;
  /** Changes on every reload, so a failed or early read is tried again. */
  reloaded: unknown;
}) {
  const [loaded, setLoaded] = useState<{ session: string; marks: VolumeMark[] | null }>();
  const session = snapshot?.session_date;
  const cutoff = snapshot?.cutoff;
  useEffect(() => {
    if (!session || !cutoff) return;
    let current = true;
    loadMarks(session, cutoff).then((marks) => {
      if (current) setLoaded({ session, marks });
    });
    return () => {
      current = false;
    };
  }, [session, cutoff, reloaded]);

  if (!session) return <p role="status">No private snapshot has been published yet.</p>;
  // A newer sweep of the same day keeps the list up while it loads.
  if (loaded?.session !== session) return <p role="status">Loading volume history…</p>;
  if (loaded.marks === null) return <p role="status">Unusual volume is unavailable right now.</p>;
  const found = findSurges(rows, loaded.marks, session);
  if ("reason" in found) return <p role="status">{found.reason}</p>;
  const { days, early, surges, total, unranked } = found;
  return (
    <>
      <p>
        Stocks that had traded at least twice their usual number of shares by {formatTime(found.cutoff)} on{" "}
        {formatDay(session)}. Usual is the middle total at that time of day over up to {days} earlier full trading days.
        This is updated every half hour. Both sides come from Public.com’s regular-hours bars, which may not cover
        every trade in the market. Heavy trading says nothing about where a price goes next.
      </p>
      {early && <p className="freshness warning">
        The market closes early this day. Trading is usually thin then, so few stocks may stand out against full days.
      </p>}
      {unranked > 0 && <p>
        {unranked} {unranked === 1 ? "stock is" : "stocks are"} not ranked: no volume at this time, or fewer than{" "}
        {MIN_DAYS} earlier days of it.
      </p>}
      <h3 id="surges">Unusual volume ({surges.length === total ? total : `${surges.length} of ${total}`})</h3>
      {total === 0 ? <p>No stock is at twice its usual volume.</p> : (
        <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="surges">
          <table aria-labelledby="surges">
            <thead>
              <tr>
                {["Symbol", "Traded", "Usual", "Times usual"].map((name, index) => (
                  <th key={name} scope="col" className={index ? "numeric" : undefined}>{name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {surges.map(({ row, shares, usual, times }) => (
                <tr key={row.symbol}>
                  <th scope="row">
                    {row.symbol}
                    {row.split_note && <span className="bar-time">{row.split_note}</span>}
                  </th>
                  <td className="numeric" title={`${shares.toLocaleString("en-US")} shares`}>{formatVolume(shares)}</td>
                  <td className="numeric">{formatVolume(usual)}</td>
                  <td className="numeric">{times.toFixed(1)}×</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
