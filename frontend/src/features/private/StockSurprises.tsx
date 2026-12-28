// Whether one company usually beats or misses expected earnings, stored by the collector.
import "./stockNews.css";
import { useEffect, useState } from "react";
import { supabase } from "./client";
import { easternDate, formatDay } from "./market";

// Each stock is refreshed weekly, and a holiday can skip one week.
const OLD_MS = 15 * 86_400_000;

interface Quarter { period: string; actual: number; estimate: number; result: "Beat" | "Met" | "Missed" }
/** `fetched` is undefined when nothing has been stored for the stock. */
interface Surprises { quarters: Quarter[]; fetched?: number }

const cents = (value: number) => Math.round(value * 100) / 100;
const money = (value: number) => `${value < 0 ? "−" : ""}$${Math.abs(value).toFixed(2)}`;

function readSurprises(row: unknown): Surprises | null {
  if (row === null) return { quarters: [] };
  const { items, fetched_at } = row as { items?: unknown; fetched_at?: unknown };
  const fetched = Date.parse(String(fetched_at));
  if (!Array.isArray(items) || Number.isNaN(fetched)) return null;
  const quarters = items.flatMap((item): Quarter[] => {
    const { period, actual, estimate } = (item ?? {}) as Record<string, unknown>;
    if (typeof period !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(period)
      || typeof actual !== "number" || typeof estimate !== "number") return [];
    // Compared as shown, so two equal-looking figures never read as a beat.
    const [got, expected] = [cents(actual), cents(estimate)];
    return [{ period, actual: got, estimate: expected, result: got > expected ? "Beat" : got < expected ? "Missed" : "Met" }];
  });
  return { quarters, fetched };
}

function verdict(quarters: Quarter[]): string {
  const count = (result: Quarter["result"]) => quarters.filter((quarter) => quarter.result === result).length;
  const [beat, missed] = [count("Beat"), count("Missed")];
  const of = `of the last ${quarters.length} reported quarter${quarters.length === 1 ? "" : "s"}`;
  if (quarters.length >= 3 && beat >= 3) return `Usually beats: above the expected profit in ${beat} ${of}.`;
  if (quarters.length >= 3 && missed >= 3) return `Usually misses: below the expected profit in ${missed} ${of}.`;
  const tally = `above it in ${beat} and below it in ${missed} ${of}.`;
  return quarters.length >= 3 ? `Mixed record: ${tally}` : `Too few quarters to say what is usual: ${tally}`;
}

export default function StockSurprises({ symbol, now }: { symbol: string; now: number }) {
  // Kept with its symbol, so one stock's answer never shows under another.
  const [loaded, setLoaded] = useState<{ symbol: string; data: Surprises | null }>();
  useEffect(() => {
    let current = true;
    const done = (data: Surprises | null) => {
      if (current) setLoaded({ symbol, data });
    };
    supabase.from("private_surprises").select("items, fetched_at").eq("symbol", symbol).maybeSingle().then(
      (result) => done(result.error ? null : readSurprises(result.data)),
      () => done(null),
    );
    return () => {
      current = false;
    };
  }, [symbol]);

  const data = loaded?.symbol === symbol ? loaded.data : undefined;
  const old = data?.fetched !== undefined && now - data.fetched > OLD_MS;
  return (
    <section className="stock-news" aria-labelledby="stock-surprises-heading">
      <h4 id="stock-surprises-heading">Earnings against expectations</h4>
      {data === undefined ? <p role="status">Loading past earnings…</p>
        : data === null ? <p role="status">Past earnings are unavailable right now.</p>
        : data.fetched === undefined ? <p>Past earnings have not been loaded yet.</p>
        : <>
          {data.quarters.length === 0 ? <p>No past quarters with an expected figure were found at the last fetch.</p> : <>
            <p>{verdict(data.quarters)}</p>
            <ul>
              {data.quarters.map((quarter) => (
                <li key={quarter.period}>
                  <strong>{quarter.result}</strong>: {money(quarter.actual)} a share, {money(quarter.estimate)} expected
                  <span> · quarter to {formatDay(quarter.period)}</span>
                </li>
              ))}
            </ul>
          </>}
          <p className={old ? "freshness warning" : undefined}>
            From Finnhub, fetched {formatDay(easternDate(data.fetched))}. These are analysts' measures of profit and can
            differ from the company's own accounts. Past results do not say what the next report will show.
            {old ? " This is old; the weekly refresh may have stopped." : ""}
          </p>
        </>}
    </section>
  );
}
