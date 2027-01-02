// Sales and profit per share over up to five fiscal years, for the opened stock only.
import { useEffect, useState } from "react";
import { usd } from "../screener/format";
import { supabase } from "./client";
import { easternDate, formatDay } from "./market";
import { bars, readYearly, type Year, type Yearly } from "./yearly";

const month = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
const WIDTH = 60;

function Bars({ title, years, field }: { title: string; years: readonly Year[]; field: "sales" | "profit" }) {
  const drawn = bars(years.map((year) => year[field]));
  return (
    <div>
      <h5>{title}</h5>
      {/* The list under the chart says every value, so the drawing is decoration to a screen reader. */}
      <svg viewBox={`0 0 ${years.length * WIDTH} 100`} preserveAspectRatio="none" aria-hidden="true">
        {drawn.bars.map((bar, at) => bar && <rect key={years[at].ended} className={bar.loss ? "loss" : undefined}
          x={at * WIDTH + 10} y={bar.y} width={WIDTH - 20} height={bar.height} />)}
        <line x1="0" x2={years.length * WIDTH} y1={drawn.zero} y2={drawn.zero} />
      </svg>
      <ul style={{ gridTemplateColumns: `repeat(${years.length}, 1fr)` }}>
        {years.map((year) => {
          const value = year[field];
          return <li key={year.ended}>
            <span>{month.format(Date.parse(year.ended))}</span> {value === null ? "No figure" : usd.format(value)}
          </li>;
        })}
      </ul>
    </div>
  );
}

export default function YearlyFigures({ symbol }: { symbol: string }) {
  // Kept with its symbol, so one stock's answer never shows under another.
  const [loaded, setLoaded] = useState<{ symbol: string; yearly: Yearly | null }>();
  useEffect(() => {
    let current = true;
    const done = (yearly: Yearly | null) => {
      if (current) setLoaded({ symbol, yearly });
    };
    supabase.from("private_yearly_figures").select("yearly, fetched_at").eq("symbol", symbol).maybeSingle().then(
      (result) => done(result.error ? null : readYearly(result.data)),
      () => done(null),
    );
    return () => {
      current = false;
    };
  }, [symbol]);

  const yearly = loaded?.symbol === symbol ? loaded.yearly : undefined;
  return (
    <section className="yearly-figures" aria-labelledby="yearly-figures-heading">
      <h4 id="yearly-figures-heading">Past years, per share</h4>
      {yearly === undefined ? <p role="status">Loading past years…</p>
        : yearly === null ? <p role="status">Past years are unavailable right now.</p>
        : yearly.years.length === 0 ? <p>No past years are stored for this stock. Finnhub has none for banks.</p>
        : <>
          <Bars title="Sales per share" years={yearly.years} field="sales" />
          <Bars title="Profit per share" years={yearly.years} field="profit" />
          <p className="stock-note">
            Each of the company&apos;s own fiscal years, named by the month it ended. A bar below the line is a loss.
            From Finnhub, fetched {formatDay(easternDate(yearly.fetched))}.
          </p>
        </>}
    </section>
  );
}
