// What one company does, stored by a script run by hand on the owner's PC.
import "./companyInfo.css";
import { useEffect, useState } from "react";
import { supabase } from "./client";
import { easternDate, formatDay } from "./market";

const LICENCE = "https://creativecommons.org/licenses/by-sa/4.0/";

/** `fetched` is undefined when nothing has been stored for the stock. */
interface Company { website?: string; industry?: string; description?: string; article?: string; fetched?: number }

const text = (value: unknown) => typeof value === "string" && value ? value : undefined;

/** Only web links, so a stored value can never run script. */
function link(value: unknown) {
  const url = URL.parse(String(value));
  return url && (url.protocol === "https:" || url.protocol === "http:") ? url : undefined;
}

function readCompany(row: unknown): Company | null {
  if (row === null) return {};
  const { website, industry, description, article, fetched_at } = row as Record<string, unknown>;
  const fetched = Date.parse(String(fetched_at));
  if (Number.isNaN(fetched)) return null;
  const source = link(article);
  // The licence needs the article's link, so text without one is not shown.
  const credited = source?.protocol === "https:" && source.hostname === "en.wikipedia.org";
  return {
    fetched, website: link(website)?.href, industry: text(industry),
    ...(credited && { article: source.href, description: text(description) }),
  };
}

export default function CompanyInfo({ symbol }: { symbol: string }) {
  // Kept with its symbol, so one stock's answer never shows under another.
  const [loaded, setLoaded] = useState<{ symbol: string; company: Company | null }>();
  useEffect(() => {
    let current = true;
    const done = (company: Company | null) => {
      if (current) setLoaded({ symbol, company });
    };
    supabase.from("private_companies").select("website, industry, description, article, fetched_at")
      .eq("symbol", symbol).maybeSingle().then(
        (result) => done(result.error ? null : readCompany(result.data)),
        () => done(null),
      );
    return () => {
      current = false;
    };
  }, [symbol]);

  const company = loaded?.symbol === symbol ? loaded.company : undefined;
  return (
    <section className="company-info" aria-labelledby="company-info-heading">
      <h4 id="company-info-heading">About</h4>
      {company === undefined ? <p role="status">Loading company details…</p>
        : company === null ? <p role="status">Company details are unavailable right now.</p>
        : company.fetched === undefined ? <p>Company details have not been loaded yet.</p>
        : <>
          <p>{company.description ?? "No description is stored for this company."}</p>
          {(company.industry || company.website) && <dl>
            {company.industry && <><dt>Industry</dt><dd>{company.industry}</dd></>}
            {company.website && <>
              <dt>Website</dt>
              <dd><a href={company.website} target="_blank" rel="noopener noreferrer">
                {new URL(company.website).hostname}
              </a></dd>
            </>}
          </dl>}
          <p className="source">
            {company.description && <>
              Description shortened from{" "}
              <a href={company.article} target="_blank" rel="noopener noreferrer">Wikipedia</a>,{" "}
              <a href={LICENCE} target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>.{" "}
            </>}
            Industry and website from Finnhub. Fetched {formatDay(easternDate(company.fetched))}. Links
            open in a new tab.
          </p>
        </>}
    </section>
  );
}
