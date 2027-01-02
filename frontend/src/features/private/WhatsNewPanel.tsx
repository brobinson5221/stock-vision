// "What's new": the watched stocks' recent headlines, filings, insider trades and rating changes.
import "./stockNews.css";
import { Fragment, useEffect, useState } from "react";
import { supabase } from "./client";
import { formatDay } from "./market";
import { NEW_DAYS, SOURCES, whatsNew, type SourceId } from "./whatsNew";

type Answers = Record<SourceId, unknown[] | null>;

export default function WhatsNewPanel({ symbols, kept, now, reloaded, onOpen }: {
  symbols: readonly string[];
  /** Held by the screen, so "Back" finds the list, and the button to return to, already there. */
  kept: Map<string, unknown>;
  now: number;
  /** A new object after every page reload, which reads the sources again. */
  reloaded: object | undefined;
  onOpen: (symbol: string, within: string) => void;
}) {
  const key = symbols.join(",");
  // Kept with its list, so one watchlist's answers are never read as another's.
  const [loaded, setLoaded] = useState(() => kept.get("news") as { key: string; answers: Answers } | undefined);
  useEffect(() => {
    if (!key) return;
    let current = true;
    const wanted = key.split(",");
    Promise.all(SOURCES.map(({ view, columns }) => supabase.from(view).select(columns).in("symbol", wanted).then(
      (result) => (result.error || !Array.isArray(result.data) ? null : result.data as unknown[]),
      () => null,
    ))).then((results) => {
      if (current) {
        const next = { key, answers: Object.fromEntries(SOURCES.map(({ id }, at) => [id, results[at]])) as Answers };
        kept.set("news", next);
        setLoaded(next);
      }
    });
    return () => {
      current = false;
    };
  }, [key, kept, reloaded]);

  if (symbols.length === 0) {
    return <p role="status">Your watchlist is empty. Choose All stocks and press Watch on a row to add a stock.</p>;
  }
  if (loaded?.key !== key) return <p role="status">Loading what’s new…</p>;
  const { stocks, sources } = whatsNew(symbols, loaded.answers, now);
  const quiet = symbols.length - stocks.length;
  return (
    <section className="stock-news whats-new" aria-labelledby="whats-new-heading">
      <h3 id="whats-new-heading">What’s new on your watchlist</h3>
      <p>
        Headlines, filings and insider reports dated in the last {NEW_DAYS} days, and analyst counts that differ from the
        month before. Links open in a new tab. Not advice.
      </p>
      {sources.map(({ label, unavailable, missing, old }) => (unavailable
        ? <p key={label} className="freshness warning">{label} are unavailable right now.</p>
        : <Fragment key={label}>
          {missing.length > 0 && <p>{label} have not been loaded for: {missing.join(", ")}.</p>}
          {old.length > 0 && <p className="freshness warning">
            {label} are old for: {old.join(", ")}. The fetch may have stopped.
          </p>}
        </Fragment>
      ))}
      {stocks.map(({ symbol, items }) => (
        <section key={symbol} aria-labelledby={`new-${symbol}`}>
          <h4 id={`new-${symbol}`}>
            <button type="button" className="symbol-link" data-symbol={symbol}
              onClick={() => onOpen(symbol, ".whats-new")}>{symbol}</button>
          </h4>
          <ul>
            {items.map((item, at) => (
              <li key={`${item.url ?? item.text} ${at}`}>
                {item.url ? <a href={item.url} target="_blank" rel="noopener noreferrer">{item.text}</a> : item.text}
                <span>{formatDay(item.day)}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {quiet > 0 && <p role="status">
        Nothing recent in what was loaded for {quiet} {quiet === 1 ? "stock" : "stocks"}.
      </p>}
    </section>
  );
}
