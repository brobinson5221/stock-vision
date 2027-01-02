// Validates the stored headlines, SEC filings and analyst counts of one stock, for its page and "What's new".

export interface Story { headline: string; source: string; url: string; published: number }
/** `fetched` is undefined when nothing has been stored for the stock. */
export interface News { stories: Story[]; fetched?: number }

export function readNews(row: unknown): News | null {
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

const KINDS: Record<string, string> = { "10-K": "Annual report", "10-Q": "Quarterly report", "8-K": "Current report" };

export interface Filing { form: string; kind: string; filed: string; url: string }
export interface Filings { filings: Filing[]; fetched?: number }

export function readFilings(row: unknown): Filings | null {
  if (row === null) return { filings: [] };
  const { items, fetched_at } = row as { items?: unknown; fetched_at?: unknown };
  const fetched = Date.parse(String(fetched_at));
  if (!Array.isArray(items) || Number.isNaN(fetched)) return null;
  const filings = items.flatMap((item): Filing[] => {
    const { form, filed, url } = (item ?? {}) as Record<string, unknown>;
    // Only links to the SEC, so a stored value can never run script or lead elsewhere.
    if (typeof form !== "string" || typeof filed !== "string" || typeof url !== "string"
      || !url.startsWith("https://www.sec.gov/") || !/^\d{4}-\d{2}-\d{2}$/.test(filed)) return [];
    const base = KINDS[form.replace("/A", "")];
    return base ? [{ form, kind: form.endsWith("/A") ? `${base}, amended` : base, filed, url }] : [];
  });
  return { filings, fetched };
}

export interface RatingMonth { period: string; buy: number; hold: number; sell: number }
export interface Ratings { months: RatingMonth[]; fetched?: number }

/** Months newest first. */
export function readRatings(row: unknown): Ratings | null {
  if (row === null) return { months: [] };
  const { months, fetched_at } = row as { months?: unknown; fetched_at?: unknown };
  const fetched = Date.parse(String(fetched_at));
  if (!Array.isArray(months) || Number.isNaN(fetched)) return null;
  const read = months.flatMap((item): RatingMonth[] => {
    const { period, buy, hold, sell } = (item ?? {}) as Record<string, unknown>;
    const counts = [buy, hold, sell];
    return typeof period === "string" && !Number.isNaN(Date.parse(`${period}T12:00:00Z`))
      && counts.every((count) => Number.isInteger(count) && (count as number) >= 0)
      && counts.some((count) => count !== 0)
      ? [{ period, buy, hold, sell } as RatingMonth] : [];
  });
  return { months: read.sort((a, b) => b.period.localeCompare(a.period)), fetched };
}
