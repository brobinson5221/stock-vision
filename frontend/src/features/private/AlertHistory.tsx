// Every alert that went off, newest first, and what the stock or sector did next.
import { useEffect, useState } from "react";
import type { ScreenerRow } from "../screener/browse.ts";
import { outcomes, type After } from "./alertOutcomes.ts";
import { alertText, readAlertLog, type Alert } from "./chartMarks.ts";
import { supabase } from "./client";
import { formatDay } from "./market.ts";
import { Moved } from "./Moved";
import type { Splits } from "./splits";
import { useCloses } from "./useCloses";

const MOST = 500;

/** The whole log: undefined while loading, null if unreadable, "off" before its migration. Beside
 *  it, whether the last read failed. */
function useLog(cutoff: string | undefined): [Alert[] | "off" | null | undefined, boolean] {
  const [log, setLog] = useState<Alert[] | "off" | null>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    // A failed reload keeps the list already shown.
    const done = (next: Alert[] | "off" | null) => {
      if (!current) return;
      setLog((shown) => next ?? shown ?? null);
      setFailed(next === null);
    };
    supabase.from("private_alert_log").select("*")
      .order("day", { ascending: false }).order("subject").limit(MOST).then(
        (result) => {
          const missing = result.error?.code === "PGRST205" || result.error?.code === "42P01";
          done(missing ? "off" : result.error ? null : readAlertLog(result.data));
        },
        () => done(null),
      );
    return () => {
      current = false;
    };
  }, [cutoff]);
  return [log, failed];
}

function Since({ label, after }: { label: string; after: After }) {
  return (
    <span>
      {label}:{" "}
      {after === "waiting" ? "not yet" : after === "none" ? "no stored price"
        : <><Moved percent={after.percent} /> to {formatDay(after.on)}</>}
    </span>
  );
}

export default function AlertHistory({ rows, splits, now, cutoff }: {
  rows: readonly ScreenerRow[];
  /** Null when the stored splits could not be read. */
  splits: Splits | null | undefined;
  now: number;
  /** The sweep of the prices on screen; a new one reads the log and closes again. */
  cutoff: string | undefined;
}) {
  const [log, failed] = useLog(cutoff);
  const days = useCloses(cutoff);
  const list = Array.isArray(log) ? log : [];
  return (
    <section className="panel alert-history" aria-labelledby="alert-history-heading">
      <h3 id="alert-history-heading">Alert history</h3>
      {log === undefined && <p role="status">Loading alert history…</p>}
      {log === null && <p role="alert">Alert history is unavailable right now.</p>}
      {log && failed && <p role="alert">Alert history couldn't be updated, so this list may be old.</p>}
      {log === "off" && <p>Alert history starts once its database update is applied.</p>}
      {Array.isArray(log) && log.length === 0 && <p>No alert has gone off yet.</p>}
      {list.length > 0 && <>
        <p>
          Each move is measured from the last price collected on the day the alert went off, not the price at that
          moment. A sector's move is its middle stock's. This says what happened, not what will happen next time.
        </p>
        {days === undefined && <p role="status">Loading daily prices…</p>}
        {days === null && <p role="alert">Daily prices are unavailable right now, so no moves are shown.</p>}
        {splits === null && <p role="alert">Stock splits couldn't be checked, so a split can look like a big move.</p>}
        {list.length === MOST && <p>Only the newest {MOST} alerts are shown.</p>}
        <ul aria-label="Alerts that went off">
          {outcomes({ alerts: list, days: days ?? [], rows, splits, now }).map(({ alert, next, fifth, latest }) => (
            <li key={`${alert.day} ${alert.subject} ${alert.side} ${alert.level} ${alert.filter}`}>
              <span><strong>{alert.subject}</strong> · {formatDay(alert.day)}. {alertText(alert)}</span>
              {days && <span className="alert-after">
                <Since label="1 session later" after={next} />
                <Since label="5 sessions later" after={fifth} />
                <Since label="Latest stored price" after={latest} />
              </span>}
            </li>
          ))}
        </ul>
      </>}
    </section>
  );
}
