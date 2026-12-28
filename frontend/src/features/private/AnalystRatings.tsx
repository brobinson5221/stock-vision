// How many analysts say buy, hold or sell, stored by the collector after the close.
import "./stockNews.css";
import { useEffect, useState } from "react";
import { supabase } from "./client";
import { easternDate, formatDay } from "./market";

// The collector asks about each stock weekly, and Finnhub adds a month monthly.
const UNCHECKED_MS = 21 * 86_400_000;
const OUTDATED_MS = 75 * 86_400_000;

interface Month { period: string; buy: number; hold: number; sell: number }
/** `fetched` is undefined when nothing has been stored for the stock. */
interface Ratings { months: Month[]; fetched?: number }

function readRatings(row: unknown): Ratings | null {
  if (row === null) return { months: [] };
  const { months, fetched_at } = row as { months?: unknown; fetched_at?: unknown };
  const fetched = Date.parse(String(fetched_at));
  if (!Array.isArray(months) || Number.isNaN(fetched)) return null;
  const read = months.flatMap((item): Month[] => {
    const { period, buy, hold, sell } = (item ?? {}) as Record<string, unknown>;
    const counts = [buy, hold, sell];
    return typeof period === "string" && !Number.isNaN(Date.parse(`${period}T12:00:00Z`))
      && counts.every((count) => Number.isInteger(count) && (count as number) >= 0)
      && counts.some((count) => count !== 0)
      ? [{ period, buy, hold, sell } as Month] : [];
  });
  return { months: read.sort((a, b) => b.period.localeCompare(a.period)), fetched };
}

const monthName = (period: string) => new Intl.DateTimeFormat("en-US", {
  month: "long", year: "numeric", timeZone: "UTC",
}).format(new Date(`${period}T12:00:00Z`));
const total = ({ buy, hold, sell }: Month) => buy + hold + sell;
const buyShare = (month: Month) => Math.round((100 * month.buy) / total(month));

/** Compare the share saying buy, because the number of analysts changes too. */
function change(latest: Month, first: Month): string {
  const [now, then] = [buyShare(latest), buyShare(first)];
  const moved = now - then >= 5 ? "A larger share says buy than"
    : then - now >= 5 ? "A smaller share says buy than"
      : "About the same share says buy as";
  return `${moved} in ${monthName(first.period)}: ${now}% now, ${then}% then.`;
}

export default function AnalystRatings({ symbol, now }: { symbol: string; now: number }) {
  // Kept with its symbol, so one stock's answer never shows under another.
  const [loaded, setLoaded] = useState<{ symbol: string; ratings: Ratings | null }>();
  useEffect(() => {
    let current = true;
    const done = (ratings: Ratings | null) => {
      if (current) setLoaded({ symbol, ratings });
    };
    supabase.from("private_analyst_ratings").select("months, fetched_at").eq("symbol", symbol).maybeSingle().then(
      (result) => done(result.error ? null : readRatings(result.data)),
      () => done(null),
    );
    return () => {
      current = false;
    };
  }, [symbol]);

  const ratings = loaded?.symbol === symbol ? loaded.ratings : undefined;
  const latest = ratings?.months[0];
  const stale = latest !== undefined && ratings?.fetched !== undefined
    && (now - ratings.fetched > UNCHECKED_MS || now - Date.parse(`${latest.period}T12:00:00Z`) > OUTDATED_MS);
  return (
    <section className="stock-news" aria-labelledby="stock-ratings-heading">
      <h4 id="stock-ratings-heading">Analyst ratings</h4>
      {ratings === undefined ? <p role="status">Loading analyst ratings…</p>
        : ratings === null ? <p role="status">Analyst ratings are unavailable right now.</p>
        : ratings.fetched === undefined ? <p>Analyst ratings have not been loaded yet.</p>
        : latest === undefined ? <p>Finnhub lists no analyst ratings for this stock.</p>
        : <>
          <p>
            Of {total(latest)} {total(latest) === 1 ? "analyst rating" : "analyst ratings"} in {monthName(latest.period)},{" "}
            {latest.buy} {latest.buy === 1 ? "is" : "are"} buy, {latest.hold} hold and {latest.sell} sell.
            {ratings.months.length > 1 && ` ${change(latest, ratings.months[ratings.months.length - 1])}`}
          </p>
          <table>
            <caption>Analyst ratings by month. Buy includes strong buy, and sell includes strong sell.</caption>
            <thead>
              <tr><th scope="col">Month</th><th scope="col">Buy</th><th scope="col">Hold</th><th scope="col">Sell</th></tr>
            </thead>
            <tbody>
              {ratings.months.map((month) => (
                <tr key={month.period}>
                  <th scope="row">{monthName(month.period)}</th>
                  <td>{month.buy}</td><td>{month.hold}</td><td>{month.sell}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className={stale ? "freshness warning" : undefined}>
            Counts from Finnhub, checked {formatDay(easternDate(ratings.fetched))}. Not advice.
            {stale ? " These are old; newer counts have not arrived." : ""}
          </p>
        </>}
    </section>
  );
}
