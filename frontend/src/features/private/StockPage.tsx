// One stock's price lines and key numbers, shown in place of the table.
import "./stockPage.css";
import { useEffect, useRef, useState } from "react";
import type { ScreenerRow } from "../screener/browse";
import { percentBelow, rank, usablePe } from "../screener/compareMath";
import { barNote, companyFigure, compactUsd } from "../screener/StockTable";
import { usd } from "../screener/format";
import Candles from "./Candles";
import { JournalForm, type JournalStore } from "./Journal";
import { Moved } from "./Moved";
import { stockLinks } from "./links";
import { baselineFor, changeNote, withChange, type Baselines, type ChangeScreen } from "./changes";
import { supabase } from "./client";
import type { PrivateSnapshot } from "./data";
import { dividendText, readDividends, type Dividends } from "./dividends.ts";
import { peText, sectorPes } from "./peSector";
import { change, line, type History } from "./history.ts";
import { easternDate, formatDay, formatTime } from "./market.ts";
import ResearchQuestions from "./ResearchQuestions";
import type { Splits } from "./splits";
import StockHistory from "./StockHistory";
import TypicalDay from "./TypicalDay";

const ratio = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const WIDTH = 600;
const HEIGHT = 160;

function Chart({ title, label, values, days = [] }: {
  title: string; label: string; values: readonly number[]; days?: readonly number[];
}) {
  const drawn = values.length > 1 ? line(values, days, WIDTH, HEIGHT) : undefined;
  const moved = change(values) ?? 0;
  return (
    <section className="stock-chart printed" aria-label={title}>
      <h4>{title}{drawn && <> <Moved percent={moved} /></>}</h4>
      {drawn ? <>
        <svg className={moved > 0 ? "gain" : moved < 0 ? "loss" : ""} viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          preserveAspectRatio="none" role="img" aria-label={label}>
          {drawn.breaks.map((at) => <line key={at} className="day" x1={at} x2={at} y1="0" y2={HEIGHT} />)}
          <line className="first" x1="0" x2={WIDTH} y1={drawn.first} y2={drawn.first} />
          <polyline points={drawn.points} />
        </svg>
        <p>
          First {usd.format(values[0])} · Low {usd.format(Math.min(...values))} · High{" "}
          {usd.format(Math.max(...values))} · Last {usd.format(values[values.length - 1])}
        </p>
      </> : <p>No price line to show.</p>}
    </section>
  );
}

/** The stored dividends: undefined while loading, false if unreadable, null if none are stored. */
function useDividends(reloaded: object | undefined): Dividends | false | null | undefined {
  const [dividends, setDividends] = useState<Dividends | false | null>();
  useEffect(() => {
    let current = true;
    const done = (value: Dividends | null | undefined) => {
      // A failed reload keeps the list already shown.
      if (current) setDividends((shown) => (value === undefined ? shown || false : value));
    };
    supabase.from("private_dividends").select("rows, fetched_at").maybeSingle().then(
      (result) => done(result.error ? undefined : readDividends(result.data)),
      () => done(undefined),
    );
    return () => {
      current = false;
    };
  }, [reloaded]);
  return dividends;
}

export default function StockPage({
  symbol, rows, snapshot, baselines, history, journal, splits, now, reloaded, warnings, onBack,
}: {
  symbol: string;
  rows: readonly ScreenerRow[];
  snapshot: PrivateSnapshot | null;
  /** Undefined while loading, null when unreadable; `history` is the same. */
  baselines: Baselines | null | undefined;
  history: { today: number[]; week: History | undefined } | null | undefined;
  journal: JournalStore;
  splits: Splits | null | undefined;
  now: number;
  /** A new object after every page reload, which fetches the dividends again. */
  reloaded: object | undefined;
  /** The page’s warnings about old or doubtful numbers, which a printed summary must carry. */
  warnings: readonly string[];
  /** Absent when the page is a view of its own, with no list to go back to. */
  onBack?: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const dividends = useDividends(reloaded);
  // Only a stock opened from a list takes focus; a view button keeps its own.
  const fromList = onBack !== undefined;
  useEffect(() => {
    if (fromList) heading.current?.focus();
  }, [symbol, fromList]);
  const stock = rows.find((row) => row.symbol === symbol);
  const back = onBack && <button type="button" onClick={onBack}>Back to the list</button>;
  if (!stock) {
    return (
      <div className="stock-page">
        {back}
        <h3 ref={heading} tabIndex={-1}>{symbol}</h3>
        <p role="status">This stock is no longer in the list.</p>
      </div>
    );
  }

  const peers = rows.filter((row) => row.sector === stock.sector);
  const size = (among: readonly ScreenerRow[]) => {
    if (stock.market_cap === null) return "Unavailable";
    const { place, of } = rank(stock.market_cap, among.map((row) => row.market_cap));
    return `#${place} of ${of}`;
  };
  const above = (among: readonly ScreenerRow[]) => {
    const pe = usablePe(stock.pe_ratio);
    if (pe === null) return "Unavailable";
    const values = among.map((row) => usablePe(row.pe_ratio));
    const { of } = rank(pe, values);
    return of < 2 ? "No others to compare" : `${percentBelow(pe, values)}% of ${of}`;
  };
  const since = (screen: ChangeScreen) => {
    if (baselines === undefined) return "Loading…";
    const baseline = baselineFor(baselines, screen, snapshot);
    const [row] = withChange([stock], baseline);
    if (row.change_pct == null || row.baseline_price == null) return "Unavailable";
    return <><Moved percent={row.change_pct} /> from {usd.format(row.baseline_price)}</>;
  };
  const sectorPe = sectorPes(peers).get(stock.sector);
  const numbers = [
    ["Price", stock.price === null ? "No price" : usd.format(stock.price) + barNote(stock)],
    ["Since first price today", since("movers")],
    ["Since last close", since("close")],
    ["Market cap", stock.market_cap === null ? "Unavailable" : compactUsd.format(stock.market_cap)],
    ["Size rank, all stocks", size(rows)],
    ["Size rank, its sector", size(peers)],
    ["P/E ratio", stock.pe_ratio === null ? "Unavailable" : ratio.format(stock.pe_ratio)],
    ["Sector middle P/E", sectorPe === undefined ? "Unavailable" : ratio.format(sectorPe)],
    ["P/E vs peers", peText(stock.pe_ratio, sectorPe)],
    ["P/E higher than, all stocks", above(rows)],
    ["P/E higher than, its sector", above(peers)],
    ["Sales growth", companyFigure("revenue_growth", stock.revenue_growth)],
    ["Profit margin", companyFigure("net_margin", stock.net_margin)],
    ["Debt to equity", companyFigure("debt_to_equity", stock.debt_to_equity)],
    ["Next dividend", dividends === undefined ? "Loading…" : dividends === false ? "Unavailable"
      : dividends === null ? "Not loaded yet" : dividendText(dividends, symbol, now)],
  ] as const;
  const notes = (["movers", "close"] as const).flatMap((screen) => {
    const baseline = baselineFor(baselines, screen, snapshot);
    return baseline ? [changeNote(screen, baseline)] : [];
  });
  const charts = history === undefined ? <p role="status">Loading price lines…</p>
    : history === null ? <p>Price lines are unavailable right now.</p>
    : <>
      <Chart title="Today" label={`${symbol} price today`} values={history.today} />
      <Chart title="5 days" label={`${symbol} price over five sessions`}
        values={history.week?.week ?? []} days={history.week?.weekDays} />
    </>;
  const printed = [
    snapshot ? `Prices as of ${formatDay(snapshot.session_date)} ${formatTime(snapshot.cutoff)}, from Public.com.` : "",
    `Printed ${formatDay(easternDate(now))}.`,
    ...warnings,
    stock.split_note ? `Stock split: ${stock.split_note}. Price changes across it are not adjusted.` : "",
    stock.doubted ? "Second source differs: Alpaca’s price was more than 1% away at the latest check." : "",
  ].filter(Boolean);
  return (
    <div className="stock-page">
      <div className="stock-actions">
        {back}
        <button type="button" onClick={() => window.print()}>Print or save as PDF</button>
      </div>
      <h3 ref={heading} tabIndex={-1}>{symbol} <span>{stock.name} · {stock.sector}</span></h3>
      <p className="print-only">{printed.join(" ")}</p>
      {charts}
      <Candles symbol={symbol} session={snapshot?.session_date} cutoff={snapshot?.cutoff} />
      <TypicalDay symbol={symbol} cutoff={snapshot?.cutoff} />
      <StockHistory symbol={symbol} cutoff={snapshot?.cutoff} journal={journal.entries}
        rows={rows} splits={splits} now={now} />
      <dl>
        {numbers.map(([label, value]) => (
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
        ))}
      </dl>
      {notes.map((note) => <p key={note} className="stock-note">{note}</p>)}
      {dividends && <p className="stock-note">
        Dividends from Alpaca, fetched {formatDay(easternDate(Date.parse(dividends.fetched_at)))}. Companies can change
        these dates, and a newly announced one can take time to appear.
      </p>}
      <nav className="stock-links" aria-label="Other sites">
        <ul>
          {stockLinks(symbol, stock.name).map(({ label, url }) => (
            <li key={label}><a href={url} target="_blank" rel="noopener noreferrer">{label}</a></li>
          ))}
        </ul>
        <p className="stock-note">Other companies’ sites, opened in a new tab. Stock Vision does not check what they show.</p>
      </nav>
      <ResearchQuestions symbol={symbol} />
      <JournalForm key={symbol} symbol={symbol} price={stock.price} journal={journal} />
    </div>
  );
}
