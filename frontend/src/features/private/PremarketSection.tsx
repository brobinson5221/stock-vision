import { useEffect, useState } from "react";
import { usd } from "../screener/format";
import { supabase } from "./client";
import { formatTime } from "./market";
import { Moved } from "./Moved";
import "./premarket.css";
import { premarketView, readPremarket, type Mover, type Premarket } from "./premarket";
import type { Splits } from "./splits";

// PostgREST's and PostgreSQL's codes for a view that does not exist yet.
const MISSING = ["PGRST205", "42P01"];

function Movers({ title, rows }: { title: string; rows: Mover[] }) {
  if (!rows.length) return null;
  return (
    <div>
      <h3>{title}</h3>
      <ul aria-label={title}>
        {rows.map((row) => (
          <li key={row.symbol}>
            <b>{row.symbol}</b> {usd.format(row.price)} <Moved percent={row.change} />{" "}
            <small>{formatTime(row.asOf)}</small>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** How stocks traded before today's open, against the previous close. */
export default function PremarketSection({ now, reloaded, watched, splits }: {
  now: number;
  /** A new object after every page reload, which fetches the prices again. */
  reloaded: object | undefined;
  watched: ReadonlySet<string>;
  /** Undefined while the split list is unread, missing or old. */
  splits: Splits["rows"] | undefined;
}) {
  // Undefined until a row has been read; null when none is stored.
  const [stored, setStored] = useState<Premarket | null>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    const done = (value: Premarket | null | undefined) => {
      if (!current) return;
      setFailed(value === undefined);
      // A failed reload keeps the prices already shown.
      if (value !== undefined) setStored(value);
    };
    supabase.from("private_premarket").select("day, rows, fetched_at").maybeSingle().then(
      ({ data, error }) => {
        // Without the migration there is no section, rather than an error on every visit.
        if (error) done(MISSING.includes(error.code) ? null : undefined);
        else done(readPremarket(data));
      },
      () => done(undefined),
    );
    return () => {
      current = false;
    };
  }, [reloaded]);

  if (!stored) return failed ? <p>Prices before the open are unavailable right now.</p> : null;
  const view = premarketView(stored, now, watched, splits);
  if (!view) return null;
  const { risers, fallers, mine, split, asOf, old, opened } = view;
  return (
    <section className="premarket" aria-label="Before the open">
      <details>
        <summary>Before the open: how stocks {opened ? "traded" : "are trading"}</summary>
        <div className="premarket-lists">
          <Movers title="Your watchlist before the open" rows={mine} />
          <Movers title="Biggest risers before the open" rows={risers} />
          <Movers title="Biggest fallers before the open" rows={fallers} />
        </div>
      </details>
      <p className={old || failed ? "freshness warning" : undefined}>
        Prices from before today’s open, against the previous close, up to {formatTime(asOf)}. From Alpaca, 15 minutes
        delayed. Trading before the open is thin, so a price can move a lot on few shares.
        {old ? " These are old; the updates before the open stopped early." : ""}
        {failed ? " They could not be refreshed just now." : ""}
      </p>
      {split.length > 0 && <p className="freshness warning">
        Not shown, because of a stock split today: {split.join(", ")}.
      </p>}
      {!splits && <p className="freshness warning">
        Stock splits could not be checked, so a split today would look like a huge move.
      </p>}
    </section>
  );
}
