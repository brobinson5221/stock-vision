// The recent headlines, filings, insider trades and rating changes of the watched stocks.
import { readInsiders } from "./insiders.ts";
import { addDays, easternDate, formatDay } from "./market.ts";
import { readFilings, readNews, readRatings, type RatingMonth } from "./stockRecords.ts";

/** Today and the six days before it, Eastern. */
export const NEW_DAYS = 7;
// A rating month older than this is not news, however it compares.
const RECENT_MONTH_DAYS = 45;
const DAY_MS = 86_400_000;

export interface NewItem {
  /** YYYY-MM-DD, Eastern. */
  day: string;
  text: string;
  url?: string;
}

interface Read { fetched?: number; items: NewItem[] }

const many = (count: number, word: string) => `${count} ${word}`;
const ratingsText = (now: RatingMonth, then: RatingMonth) =>
  `Analyst ratings changed: ${many(now.buy, "buy")}, ${many(now.hold, "hold")}, ${many(now.sell, "sell")} ` +
  `(the month before: ${then.buy}, ${then.hold}, ${then.sell}).`;

export const SOURCES = [
  {
    id: "news", label: "Headlines", view: "private_news", columns: "symbol, items, fetched_at",
    // Older than this means the daily fetch has stopped, as on the stock page.
    oldAfter: 4 * DAY_MS,
    read(row: unknown): Read | null {
      const news = readNews(row);
      return news && { fetched: news.fetched, items: news.stories.map((story) => ({
        day: easternDate(story.published), url: story.url,
        text: story.source ? `${story.headline} (${story.source})` : story.headline,
      })) };
    },
  },
  {
    id: "filings", label: "SEC filings", view: "private_filings", columns: "symbol, items, fetched_at",
    oldAfter: 4 * DAY_MS,
    read(row: unknown): Read | null {
      const data = readFilings(row);
      return data && { fetched: data.fetched, items: data.filings.map((filing) => ({
        day: filing.filed, url: filing.url, text: `${filing.kind} (${filing.form}) filed with the SEC`,
      })) };
    },
  },
  {
    id: "insiders", label: "Insider trades", view: "private_insiders", columns: "symbol, items, totals, fetched_at",
    oldAfter: 15 * DAY_MS,
    read(row: unknown): Read | null {
      const data = readInsiders(row);
      return data && { fetched: data.fetched, items: (data.trades ?? []).map((trade) => ({
        day: trade.filed,
        text: `Insider ${trade.name} ${trade.kind === "buy" ? "bought" : "sold"} ` +
          `${trade.shares.toLocaleString("en-US")} ${trade.shares === 1 ? "share" : "shares"} on ${formatDay(trade.date)}`,
      })) };
    },
  },
  {
    id: "ratings", label: "Analyst ratings", view: "private_analyst_ratings", columns: "symbol, months, fetched_at",
    oldAfter: 21 * DAY_MS,
    read(row: unknown, today: string): Read | null {
      const data = readRatings(row);
      if (!data) return null;
      const [now, then] = data.months;
      const changed = now && then && now.period >= addDays(today, -RECENT_MONTH_DAYS)
        && (now.buy !== then.buy || now.hold !== then.hold || now.sell !== then.sell);
      // Dated by the month it belongs to, which is older than a week for most of it.
      return { fetched: data.fetched, items: changed ? [{ day: now.period, text: ratingsText(now, then) }] : [] };
    },
  },
] as const;

export type SourceId = (typeof SOURCES)[number]["id"];

export interface SourceState {
  label: string;
  /** The view could not be read at all. */
  unavailable: boolean;
  /** Watched stocks with nothing stored or a row that could not be read. */
  missing: string[];
  /** Watched stocks whose stored row is old. */
  old: string[];
}

export interface StockNewItems { symbol: string; items: NewItem[] }

/**
 * `answers` holds each view's rows, or null for a view that failed. A source that is missing says so
 * for itself and never hides another.
 */
export function whatsNew(
  symbols: readonly string[], answers: Record<SourceId, unknown[] | null>, now: number,
): { stocks: StockNewItems[]; sources: SourceState[] } {
  const today = easternDate(now);
  const since = addDays(today, 1 - NEW_DAYS);
  const found = new Map<string, NewItem[]>(symbols.map((symbol) => [symbol, []]));
  const sources = SOURCES.map(({ id, label, oldAfter, read }): SourceState => {
    const rows = answers[id];
    const state: SourceState = { label, unavailable: rows === null, missing: [], old: [] };
    if (rows === null) return state;
    const bySymbol = new Map(rows.map((row) => [(row as { symbol?: unknown } | null)?.symbol, row]));
    for (const symbol of symbols) {
      const data = bySymbol.has(symbol) ? read(bySymbol.get(symbol), today) : null;
      if (data?.fetched === undefined) {
        state.missing.push(symbol);
        continue;
      }
      if (now - data.fetched > oldAfter) state.old.push(symbol);
      // A rating month is dated its first day, and is judged by its own age above.
      found.get(symbol)!.push(...data.items.filter((item) => id === "ratings" || item.day >= since));
    }
    return state;
  });
  const stocks = [...found].flatMap(([symbol, items]) => (items.length
    ? [{ symbol, items: items.sort((a, b) => b.day.localeCompare(a.day)) }] : []))
    .sort((a, b) => b.items[0].day.localeCompare(a.items[0].day) || a.symbol.localeCompare(b.symbol));
  return { stocks, sources };
}
