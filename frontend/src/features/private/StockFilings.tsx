// A company's newest reports to the SEC for one stock, stored by the collector after the close.
import "./stockNews.css";
import { useEffect, useState } from "react";
import { supabase } from "./client";
import { easternDate, formatDay } from "./market";

// Covers a long weekend; older than this means the daily fetch has stopped.
const OLD_MS = 4 * 86_400_000;
const KINDS: Record<string, string> = { "10-K": "Annual report", "10-Q": "Quarterly report", "8-K": "Current report" };

interface Filing { form: string; kind: string; filed: string; url: string }
/** `fetched` is undefined when nothing has been stored for the stock. */
interface Filings { filings: Filing[]; fetched?: number }

function readFilings(row: unknown): Filings | null {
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

export default function StockFilings({ symbol, now }: { symbol: string; now: number }) {
  // Kept with its symbol, so one stock's answer never shows under another.
  const [loaded, setLoaded] = useState<{ symbol: string; data: Filings | null }>();
  useEffect(() => {
    let current = true;
    const done = (data: Filings | null) => {
      if (current) setLoaded({ symbol, data });
    };
    supabase.from("private_filings").select("items, fetched_at").eq("symbol", symbol).maybeSingle().then(
      (result) => done(result.error ? null : readFilings(result.data)),
      () => done(null),
    );
    return () => {
      current = false;
    };
  }, [symbol]);

  const data = loaded?.symbol === symbol ? loaded.data : undefined;
  const day = (at: number) => formatDay(easternDate(at));
  // The SEC writes share classes with a hyphen: BRK-B.
  const all = `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${encodeURIComponent(symbol.replace(".", "-"))}`;
  return (
    <section className="stock-news" aria-labelledby="stock-filings-heading">
      <h4 id="stock-filings-heading">SEC filings</h4>
      {data === undefined ? <p role="status">Loading filings…</p>
        : data === null ? <p role="status">Filings are unavailable right now.</p>
        : data.fetched === undefined ? <p>Filings have not been loaded yet.</p>
        : <>
          {data.filings.length === 0 ? <p>No annual, quarterly or current reports were found at the last fetch.</p> : (
            <ul>
              {data.filings.map((filing) => (
                <li key={filing.url}>
                  <a href={filing.url} target="_blank" rel="noopener noreferrer">{filing.kind} ({filing.form})</a>
                  <span>Filed {formatDay(filing.filed)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className={now - data.fetched > OLD_MS ? "freshness warning" : undefined}>
            List from Finnhub, fetched {day(data.fetched)}. Links open in a new tab.
            {now - data.fetched > OLD_MS ? " This is old; the daily fetch may have stopped." : ""}
          </p>
        </>}
      <p>
        <a href={all} target="_blank" rel="noopener noreferrer">All filings by this company on sec.gov</a>
      </p>
    </section>
  );
}
