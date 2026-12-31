import { useEffect, useState } from "react";
import { supabase } from "./client";
import { indexesAreOld, readIndexes, type Indexes } from "./indexes";
import "./indexStrip.css";
import { easternDate, formatDay, formatTime } from "./market";

// PostgREST's and PostgreSQL's codes for a view that does not exist yet.
const MISSING = ["PGRST205", "42P01"];
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

/** The market's backdrop: what the index funds have done since the previous close. */
export default function IndexStrip({ now, reloaded }: {
  now: number;
  /** A new object after every page reload, which fetches the funds again. */
  reloaded: object | undefined;
}) {
  // Undefined until a row has been read; null when none is stored.
  const [indexes, setIndexes] = useState<Indexes | null>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    const done = (value: Indexes | null | undefined) => {
      if (!current) return;
      setFailed(value === undefined);
      // A failed reload keeps the figures already shown.
      if (value !== undefined) setIndexes(value);
    };
    supabase.from("private_indexes").select("rows").maybeSingle().then(
      ({ data, error }) => {
        // Without the migration there is no strip, rather than an error on every visit.
        if (error) done(MISSING.includes(error.code) ? null : undefined);
        else done(data === null ? null : readIndexes(data) ?? undefined);
      },
      () => done(undefined),
    );
    return () => {
      current = false;
    };
  }, [reloaded]);

  if (!indexes) return failed ? <p>Index funds are unavailable right now.</p> : null;
  const { funds, asOf, atClose } = indexes;
  const old = indexesAreOld(asOf, now);
  const day = formatDay(easternDate(asOf));
  return (
    <section className="index-strip" aria-label="Index funds">
      <ul>
        {funds.map(({ symbol, name, price, change }) => {
          // Judged by the shown figure, so a rounded zero has no arrow or colour.
          const shown = Math.round(change * 100);
          return (
            <li key={symbol}>
              <span>{name} <small>{symbol}</small></span> <b>{money.format(price)}</b>{" "}
              <span className={shown > 0 ? "gain" : shown < 0 ? "loss" : undefined}>
                {shown !== 0 && <span aria-hidden="true">{shown > 0 ? "▲ " : "▼ "}</span>}{percent.format(change)}%
              </span>
            </li>
          );
        })}
      </ul>
      <p className={old || failed ? "freshness warning" : undefined}>
        Funds that track each index, against the previous close,{" "}
        {atClose ? `at the close ${day}` : `as of ${day} ${formatTime(asOf)}`}. From Alpaca, 15 minutes delayed.
        {old ? " These are old; newer prices are due." : ""}
        {failed ? " They could not be refreshed just now." : ""}
      </p>
    </section>
  );
}
