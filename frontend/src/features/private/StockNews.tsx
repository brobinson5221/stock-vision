// Recent headlines for one stock, stored by the collector after the close.
import "./stockNews.css";
import { useEffect, useState } from "react";
import { supabase } from "./client";
import { easternDate, formatDay } from "./market";

// Covers a long weekend; older than this means the daily fetch has stopped.
const OLD_MS = 4 * 86_400_000;

interface Story { headline: string; source: string; url: string; published: number }
/** `fetched` is undefined when nothing has been stored for the stock. */
interface News { stories: Story[]; fetched?: number }

function readNews(row: unknown): News | null {
  if (row === null) return { stories: [] };
  const { items, fetched_at } = row as { items?: unknown; fetched_at?: unknown };
  const fetched = Date.parse(String(fetched_at));
  if (!Array.isArray(items) || Number.isNaN(fetched)) return null;
  const stories = items.flatMap((item): Story[] => {
    const { headline, source, url, published_at } = (item ?? {}) as Record<string, unknown>;
    const published = Date.parse(String(published_at));
    // Only https links, so a stored value can never run script.
    return typeof headline === "string" && typeof source === "string" && typeof url === "string"
      && url.startsWith("https://") && !Number.isNaN(published)
      ? [{ headline, source, url, published }] : [];
  });
  return { stories, fetched };
}

export default function StockNews({ symbol, now }: { symbol: string; now: number }) {
  // Kept with its symbol, so one stock's answer never shows under another.
  const [loaded, setLoaded] = useState<{ symbol: string; news: News | null }>();
  useEffect(() => {
    let current = true;
    const done = (news: News | null) => {
      if (current) setLoaded({ symbol, news });
    };
    supabase.from("private_news").select("items, fetched_at").eq("symbol", symbol).maybeSingle().then(
      (result) => done(result.error ? null : readNews(result.data)),
      () => done(null),
    );
    return () => {
      current = false;
    };
  }, [symbol]);

  const news = loaded?.symbol === symbol ? loaded.news : undefined;
  const day = (at: number) => formatDay(easternDate(at));
  return (
    <section className="stock-news" aria-labelledby="stock-news-heading">
      <h4 id="stock-news-heading">News</h4>
      {news === undefined ? <p role="status">Loading headlines…</p>
        : news === null ? <p role="status">Headlines are unavailable right now.</p>
        : news.fetched === undefined ? <p>Headlines have not been loaded yet.</p>
        : <>
          {news.stories.length === 0 ? <p>No stories in the week before the last fetch.</p> : (
            <ul>
              {news.stories.map((story) => (
                <li key={story.url}>
                  <a href={story.url} target="_blank" rel="noopener noreferrer">{story.headline}</a>
                  <span>{story.source && `${story.source} · `}{day(story.published)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className={now - news.fetched > OLD_MS ? "freshness warning" : undefined}>
            Headlines from Finnhub, fetched {day(news.fetched)}. Links open in a new tab.
            {now - news.fetched > OLD_MS ? " These are old; the daily fetch may have stopped." : ""}
          </p>
        </>}
    </section>
  );
}
