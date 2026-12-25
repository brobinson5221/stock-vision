import { useEffect, useState } from "react";
import { supabase } from "./client";
import { formatDay } from "./market";

interface Entry { session_date: string; summary: string }

/** Null on anything unexpected. */
function readEntries(values: unknown): Entry[] | null {
  if (!Array.isArray(values)) return null;
  const valid = (values as Partial<Entry>[]).every((value) =>
    typeof value?.session_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.session_date) &&
    typeof value.summary === "string");
  return valid ? (values as Entry[]) : null;
}

export default function DiaryPanel() {
  // Undefined while loading, null when the view could not be read.
  const [entries, setEntries] = useState<Entry[] | null>();
  useEffect(() => {
    let current = true;
    const done = (next: Entry[] | null) => {
      if (current) setEntries(next);
    };
    supabase.from("private_close_diary").select("session_date, summary").then(
      (result) => done(result.error ? null : readEntries(result.data)),
      () => done(null),
    );
    return () => { current = false; };
  }, []);

  if (entries === undefined) return <p role="status">Loading the close diary…</p>;
  if (entries === null) return <p role="alert">The close diary is unavailable right now.</p>;
  if (entries.length === 0) return <p>No entries yet. One is written when a session’s last prices are stored.</p>;
  return (
    <section className="diary" aria-label="Close diary">
      <p className="heat-note">
        Written from the last collected prices, not the official close. The newest 60 sessions, newest first.
      </p>
      {entries.map(({ session_date, summary }) => (
        <article key={session_date}>
          <h3>{formatDay(session_date)}</h3>
          <p>{summary}</p>
        </article>
      ))}
    </section>
  );
}
