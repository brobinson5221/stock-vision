// Insiders' open-market buys and sales for one stock, stored by the collector after the close.
import "./stockNews.css";
import { useEffect, useState } from "react";
import { compactUsd } from "../screener/StockTable";
import { supabase } from "./client";
import { readInsiders, type Insiders } from "./insiders";
import { easternDate, formatDay } from "./market";

// Each stock is asked about once a week, two after a holiday on its weekday; older means the fetch stopped.
const OLD_MS = 15 * 86_400_000;
const count = new Intl.NumberFormat("en-US");
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const many = (amount: number, word: string, value: number) =>
  `${count.format(amount)} ${word}${amount === 1 ? "" : "s"}${amount ? ` worth ${compactUsd.format(value)}` : ""}`;

export default function StockInsiders({ symbol, now }: { symbol: string; now: number }) {
  // Kept with its symbol, so one stock's answer never shows under another.
  const [loaded, setLoaded] = useState<{ symbol: string; data: Insiders | null }>();
  useEffect(() => {
    let current = true;
    const done = (data: Insiders | null) => {
      if (current) setLoaded({ symbol, data });
    };
    supabase.from("private_insiders").select("items, totals, fetched_at").eq("symbol", symbol).maybeSingle().then(
      (result) => done(result.error ? null : readInsiders(result.data)),
      () => done(null),
    );
    return () => {
      current = false;
    };
  }, [symbol]);

  const data = loaded?.symbol === symbol ? loaded.data : undefined;
  // The SEC writes share classes with a hyphen: BRK-B.
  const all = `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&type=4&CIK=${encodeURIComponent(symbol.replace(".", "-"))}`;
  return (
    <section className="stock-news" aria-labelledby="stock-insiders-heading">
      <h4 id="stock-insiders-heading">Insider buying and selling</h4>
      {data === undefined ? <p role="status">Loading insider trades…</p>
        : data === null ? <p role="status">Insider trades are unavailable right now.</p>
        : data.fetched === undefined ? <p>Insider trades have not been loaded yet.</p>
        : <>
          {data.totals.buys + data.totals.sales === 0
            ? <p>Finnhub listed no insider buys or sales for the 180 days before {formatDay(easternDate(data.fetched))}.</p>
            : <p>
              In the 180 days before {formatDay(easternDate(data.fetched))}: {many(data.totals.buys, "buy", data.totals.bought)} and{" "}
              {many(data.totals.sales, "sale", data.totals.sold)}. One person's trades on one day count once.
              {data.trades.length > 0 && " The newest are below."}
            </p>}
          {data.trades.length > 0 && (
            <ul>
              {data.trades.map((trade) => (
                <li key={`${trade.name} ${trade.date} ${trade.kind}`}>
                  <b>{trade.name}</b> {trade.kind === "buy" ? "bought" : "sold"} {count.format(trade.shares)}{" "}
                  {trade.shares === 1 ? "share" : "shares"} at about {usd.format(trade.price)} ({compactUsd.format(trade.shares * trade.price)})
                  <span> · Traded {formatDay(trade.date)}, reported {formatDay(trade.filed)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className={now - data.fetched > OLD_MS ? "freshness warning" : undefined}>
            From Finnhub, fetched {formatDay(easternDate(data.fetched))}.
            {now - data.fetched > OLD_MS ? " This is old; the fetch may have stopped." : ""}
          </p>
          <p>
            Insiders are officers, directors and owners of more than 10%. This list does not say which, or whether a
            sale was planned in advance. Awards, gifts, option exercises and shares held back for tax are left out.
          </p>
        </>}
      <p>
        <a href={all} target="_blank" rel="noopener noreferrer">All insider reports for this company on sec.gov</a>
      </p>
    </section>
  );
}
