import { useEffect, useState, type ReactNode } from "react";
import type { ScreenerRow } from "../screener/browse";
import { supabase } from "./client";
import type { PrivateData } from "./data";
import { easternDate, formatDay, formatTime } from "./market";
import {
  dueEmails, EMAILS, expectedSweeps, readEmails, readSweepDays, recentSessions,
  type EmailRecord, type SweepDay,
} from "./status";

const NAMED = 30;

function Table({ id, title, columns, children }: {
  id: string; title: string; columns: string[]; children: ReactNode;
}) {
  return (
    <>
      <h3 id={id}>{title}</h3>
      <div className="table-scroll" tabIndex={0} role="region" aria-labelledby={id}>
        <table aria-labelledby={id}>
          <thead><tr>{columns.map((name) => <th key={name} scope="col">{name}</th>)}</tr></thead>
          <tbody>{children}</tbody>
        </table>
      </div>
    </>
  );
}

/** Replaces the main table: when prices last updated, what is missing, and which emails went out. */
export default function StatusPanel({ data, now, reloaded, volumes, lines }: {
  data: PrivateData;
  now: number;
  /** A new object after every page reload, which fetches the records again. */
  reloaded: object | undefined;
  /** Undefined while loading, null when unreadable. */
  volumes: ReadonlyMap<string, number> | null | undefined;
  lines: boolean | undefined;
}) {
  // Undefined while loading, null when the view could not be read.
  const [days, setDays] = useState<SweepDay[] | null>();
  const [emails, setEmails] = useState<EmailRecord[] | null>();

  useEffect(() => {
    let current = true;
    function load<T>(view: string, columns: string, read: (values: unknown) => T | null, set: (value: T | null) => void) {
      const done = (value: T | null) => {
        if (current) set(value);
      };
      supabase.from(view).select(columns).then(
        (result) => done(result.error ? null : read(result.data)),
        () => done(null),
      );
    }
    load("private_sweep_days", "session_date, stored", readSweepDays, setDays);
    load("private_emails", "report, session_date, sent, recorded_at", readEmails, setEmails);
    return () => { current = false; };
  }, [reloaded]);

  const { snapshot, rows, fundamentals } = data;
  const unpriced = rows.filter((row: ScreenerRow) => row.price === null).map((row) => row.symbol);
  const without = (key: "market_cap" | "pe_ratio") => rows.filter((row) => row[key] === null).length;
  const today = easternDate(now);
  const due = emails ? dueEmails(now, emails) : [];
  // Sessions from before the oldest stored one are not missing; they were never collected.
  const oldest = days?.map((day) => day.session_date).sort()[0] ?? "";

  return (
    <section aria-label="Status">
      <h3>Last update</h3>
      <p>
        {snapshot
          ? `Prices as of ${formatDay(snapshot.session_date)} ${formatTime(snapshot.cutoff)}, ` +
            `published ${formatTime(snapshot.published_at)}.`
          : "No prices have been published yet."}
      </p>
      <h3>Missing now</h3>
      <ul>
        <li>
          Stocks without a price: {unpriced.length} of {rows.length}
          {unpriced.length > 0 &&
            ` (${unpriced.slice(0, NAMED).join(", ")}${unpriced.length > NAMED ? `, and ${unpriced.length - NAMED} more` : ""})`}
        </li>
        <li>Prices more than five minutes older than the rest: {rows.filter((row) => row.older_bar).length}</li>
        <li>
          {fundamentals?.fetched_at
            ? `Market cap missing: ${without("market_cap")}. P/E missing: ${without("pe_ratio")}. ` +
              `Fetched ${formatDay(easternDate(Date.parse(fundamentals.fetched_at)))}.`
            : "Market cap and P/E: none loaded."}
        </li>
        <li>
          {volumes === undefined ? "Volume: loading…" : volumes === null ? "Volume: unavailable."
            : `Stocks without volume: ${rows.filter((row) => !volumes.has(row.symbol)).length}`}
        </li>
        <li>Price lines: {lines === undefined ? "loading…" : lines ? "loaded." : "unavailable."}</li>
      </ul>

      {days === undefined ? <p role="status">Loading recent sessions…</p>
        : days === null ? <p role="alert">Sweep counts are unavailable right now.</p> : (
          <Table id="status-days" title="Recent sessions" columns={["Day", "Price sweeps saved"]}>
            {recentSessions(now).filter(({ date }) => date >= oldest).map((session) => {
              const stored = days.find((day) => day.session_date === session.date)?.stored ?? 0;
              const expected = expectedSweeps(session);
              const running = session.date === today && now < session.close;
              return (
                <tr key={session.date}>
                  <th scope="row">{formatDay(session.date)}</th>
                  <td>
                    {running ? `${stored} so far` : `${stored} of ${expected}`}
                    {!running && stored < expected ? `, ${expected - stored} missing` : ""}
                  </td>
                </tr>
              );
            })}
          </Table>
        )}

      {emails === undefined ? <p role="status">Loading email records…</p>
        : emails === null ? <p role="alert">Email records are unavailable right now.</p>
        : due.length === 0 ? <p>No emails have been recorded yet.</p> : (
          <Table id="status-emails" title="Emails" columns={["Email", "Day", "Result"]}>
            {due.map(({ report, date, record }) => (
              <tr key={`${report} ${date}`}>
                <th scope="row">{EMAILS[report]}</th>
                <td>{formatDay(date)}</td>
                <td>{!record ? "No record" : record.sent ? `Sent ${formatTime(record.recorded_at)}` : "Failed"}</td>
              </tr>
            ))}
          </Table>
        )}
    </section>
  );
}
