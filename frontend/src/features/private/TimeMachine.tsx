// A slider back through the latest session, in half hours, from the collected five-minute prices.
import { useEffect, useState } from "react";
import type { ScreenerRow } from "../screener/browse";
import MoversBoard from "../screener/MoversBoard";
import type { Baselines } from "./changes";
import { supabase } from "./client";
import type { PrivateSnapshot } from "./data";
import type { Histories } from "./history";
import { formatDay, formatTime } from "./market";
import MarketPulse from "./MarketPulse";
import { sectorMoves } from "./sectors";
import SectorStrip from "./SectorStrip";
import StockBlocks from "./StockBlocks";
import { halfHours, readPrices, rowsAt } from "./rewind";

export default function TimeMachine({ rows, baselines, snapshot, history }: {
  rows: readonly ScreenerRow[];
  baselines: Baselines | null | undefined;
  snapshot: PrivateSnapshot | null;
  history: Histories | null | undefined;
}) {
  const session = snapshot?.session_date;
  // Kept with its session, so a new day starts at its latest prices. No slot means the latest.
  const [picked, setPicked] = useState<{ session: string; slot: number }>();
  const [sector, setSector] = useState("");
  // One entry for each half hour already downloaded; a failure is null and is tried again.
  const [loaded, setLoaded] = useState<Record<string, Map<string, number> | null>>({});
  const times = snapshot ? halfHours(snapshot) : [];
  const slot = picked && picked.session === session && picked.slot < times.length ? picked.slot : undefined;
  const key = slot === undefined ? undefined : `${session} ${slot}`;
  const prices = key === undefined ? undefined : loaded[key];

  const cached = !!prices;
  useEffect(() => {
    if (slot === undefined || cached) return;
    let current = true;
    const done = (found: Map<string, number> | null) => {
      if (current) setLoaded((before) => ({ ...before, [`${session} ${slot}`]: found }));
    };
    supabase.from("private_day_candles").select("symbol, session_date, close").eq("slot", slot).then(
      (result) => done(result.error ? null : readPrices(result.data, session!)),
      () => done(null),
    );
    return () => {
      current = false;
    };
    // A new sweep retries a failed half hour; a downloaded one is not fetched again.
  }, [session, slot, cached, snapshot?.cutoff]);

  if (!snapshot) return <p role="status">No private snapshot has been published yet.</p>;
  const at = slot === undefined ? snapshot.cutoff : times[slot];
  const shown = slot === undefined ? rows : prices && rowsAt(rows, prices);
  const then = { ...snapshot, cutoff: at };
  const moves = shown && sectorMoves(shown, baselines, then);
  return (
    <>
      <p>
        <label htmlFor="time-machine">
          Time on {formatDay(snapshot.session_date)}: <b>{formatTime(at)}{slot === undefined && " (latest)"}</b>
        </label>
      </p>
      <input id="time-machine" type="range" className="time-slider" min={0} max={times.length} step={1}
        value={slot ?? times.length} disabled={times.length === 0} aria-valuetext={formatTime(at)}
        onChange={(event) => setPicked({ session: snapshot.session_date, slot: Number(event.target.value) })} />
      <p className="chart-note">
        {times.length === 0 ? "The first half hour of this session is not over yet."
          : "Earlier times show each stock’s last collected five-minute price in the half hour before, not the official price."}
      </p>
      {!shown ? <p role="status">{prices === null ? "Prices for this time are unavailable right now." : "Loading that time’s prices…"}</p>
        : !moves ? <p role="status">{baselines === undefined ? "Loading comparison prices…" : "There is no last close to compare this time with."}</p>
        : <>
          {/* The day's line carries no times, so it is drawn only for the latest prices. */}
          <MarketPulse rows={shown} baselines={baselines} snapshot={then} history={slot === undefined ? history : null} />
          <SectorStrip rows={shown} baselines={baselines} snapshot={then} sector={sector} onSector={setSector} />
          <StockBlocks rows={shown} baselines={baselines} history={slot === undefined ? history : null} snapshot={then} sector={sector} />
          <MoversBoard note={`Biggest moves since the last close, at ${formatTime(at)}`}
            rows={shown.filter((row) => !sector || row.sector === sector).map((row) => (
              { ...row, change_pct: moves.changes.get(row.symbol) ?? null }
            ))} />
        </>}
    </>
  );
}
