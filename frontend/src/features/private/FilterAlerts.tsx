// Phone alerts on saved filters. Only a switched-on filter is stored, because the collector has
// to run it. The browser that switched it on keeps that copy in step with its saved filter, so
// this stays mounted on every view and shows itself only under "Alerts".
import { useCallback, useEffect, useRef, useState } from "react";
import { cleanFilters, FILTERS_KEY, type SavedFilter } from "../screener/filters";
import { useStored } from "../screener/useStored";
import { supabase } from "./client";
import { alertCriteria, BOUNDS, sameCriteria, type Criteria } from "./alertCriteria";

const KEY = "stock-vision:filter-alerts:v1";
const VIEW = "private_filter_alerts";
// This browser's random id, saved beside each filter it switched on.
const cleanDevice = (value: unknown) => (typeof value === "string" ? value : "");

const OLDER = "An alert still has an older filter. It is tried again on the next change or reload.";

type Stored = Criteria & { name: string; device: string };

function readRows(value: unknown): Stored[] | null {
  const good = Array.isArray(value) && value.every((row: Stored) => row && [row.name, row.device, row.q, row.sector]
    .every((text) => typeof text === "string") && BOUNDS.every((bound) => row[bound] === null || typeof row[bound] === "number"));
  return good ? [...value as Stored[]].sort((a, b) => a.name.localeCompare(b.name)) : null;
}

export default function FilterAlerts({ shown }: { shown: boolean }) {
  const [filters] = useStored(FILTERS_KEY, cleanFilters);
  const [device, setDevice] = useStored(KEY, cleanDevice);
  // Undefined while loading, null when the view could not be read.
  const [rows, setRows] = useState<Stored[] | null>();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  // Raised after each switch, so the list is read again.
  const [version, setVersion] = useState(0);
  const queue = useRef(Promise.resolve());
  const heading = useRef<HTMLHeadingElement>(null);

  // One at a time, in order, so an older copy never lands last.
  const enqueue = useCallback((task: () => Promise<void>) => {
    queue.current = queue.current.then(task);
  }, []);

  useEffect(() => {
    // Nothing to show and nothing to keep in step.
    if (!shown && !device) return;
    enqueue(async () => {
      let next: Stored[] | null = null;
      let stale = false;
      try {
        const result = await supabase.from(VIEW).select(["name", "device", "q", "sector", ...BOUNDS].join(", "));
        if (!result.error) next = readRows(result.data);
        // A browser with alerts on cannot tell whether they follow its filters.
        stale = next === null && !!device;
        for (const row of next?.filter((other) => device && other.device === device) ?? []) {
          const saved = filters.find(({ name }) => name === row.name);
          const criteria = saved && alertCriteria(saved);
          if (criteria && sameCriteria(criteria, row)) continue;
          // Re-saved: store the new version. Deleted, or no longer valid: switch it off.
          const view = supabase.from(VIEW);
          const write = await (criteria ? view.update(criteria) : view.delete()).eq("name", row.name).eq("device", device);
          if (write.error) stale = true;
          else {
            next = next!.flatMap((other) => other.name !== row.name ? [other]
              : criteria ? [{ ...other, ...criteria }] : []);
          }
        }
      } catch {
        stale = true;
      }
      // A later success takes the warning back, and leaves other words alone.
      setNote((said) => (stale ? OLDER : said === OLDER ? "" : said));
      setRows(next);
    });
  }, [filters, device, shown, version, enqueue]);

  function change(name: string, saved: SavedFilter | undefined) {
    if (busy) return;
    const criteria = saved && alertCriteria(saved);
    if (saved && !criteria) return;
    const id = device || crypto.randomUUID();
    setBusy(true);
    setNote("");
    enqueue(async () => {
      let done = false;
      try {
        const view = supabase.from(VIEW);
        const result = await (criteria
          ? view.upsert({ name, device: id, ...criteria }, { onConflict: "name" })
          : view.delete().eq("name", name));
        done = !result.error;
      } catch {
        // Reported below.
      }
      if (done && criteria) setDevice(() => id);
      setNote(done ? `Alert ${criteria ? "on" : "off"} for ${name}.`
        : `The alert for ${name} wasn't switched ${criteria ? "on" : "off"}. Try again.`);
      setVersion((value) => value + 1);
      setBusy(false);
    });
  }

  // A failed update shows on every view, where the filter was edited.
  if (!shown) return note === OLDER ? <p role="alert">Saved filter alerts: {OLDER}</p> : null;
  // Switched on, but not among this browser's saved filters.
  const elsewhere = rows?.filter((row) => !filters.some(({ name }) => name === row.name)) ?? [];

  return (
    <section className="panel" aria-labelledby="filter-alerts-heading">
      <h3 id="filter-alerts-heading" ref={heading} tabIndex={-1}>Saved filter alerts</h3>
      <p>
        Your phone is notified when a stock newly matches a saved filter: its search, sector and ranges over all stocks,
        whatever the sort. Switching one on saves that filter in your private storage. The stocks that already match are
        not sent. One alert lists all of a filter’s new stocks, a stock at most once a day, and it has to miss a range by
        more than 2% before it can count as new again. Quiet hours and the daily limit apply.
      </p>
      {rows === undefined && <p role="status">Loading filter alerts…</p>}
      {rows === null && <p role="alert">Saved filter alerts are unavailable right now.</p>}
      {rows && filters.length === 0 && elsewhere.length === 0 &&
        <p>Save a filter under “Saved filters” below the stock table to set an alert on it.</p>}
      {rows && (filters.length > 0 || elsewhere.length > 0) && (
        <ul>
          {filters.map((saved) => {
            const row = rows.find(({ name }) => name === saved.name);
            const criteria = alertCriteria(saved);
            return (
              <li key={saved.name}>
                <label>
                  <input type="checkbox" checked={!!row} aria-disabled={busy || (!row && !criteria)}
                    onChange={() => change(saved.name, row ? undefined : saved)} />{" "}
                  Alert me for “{saved.name}”
                </label>
                {!row && !criteria && <span> One of its ranges is not valid, so it cannot send alerts.</span>}
                {row && row.device !== device && criteria && !sameCriteria(criteria, row) &&
                  <span> Another browser’s version is in use. Switch off and on to use this one.</span>}
              </li>
            );
          })}
          {elsewhere.map((row) => (
            <li key={row.name}>
              <span>“{row.name}”, on from another browser</span>
              <button type="button" aria-label={`Turn off alert for ${row.name}`} aria-disabled={busy}
                onClick={() => {
                  change(row.name, undefined);
                  heading.current?.focus(); // The pressed button goes with its row.
                }}>
                Turn off
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="note" role="status">{note}</p>
    </section>
  );
}
