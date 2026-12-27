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
  // Kept with its session, so a new day starts at its latest prices. Nothing picked means the latest.
  // "from" is what was on screen, which stays there while the picked time downloads.
  const [picked, setPicked] = useState<{ session: string; slot: number; from?: number }>();
  const [sector, setSector] = useState("");
  // One entry for each half hour already downloaded; a failure is null and is tried again.
  const [loaded, setLoaded] = useState<Record<string, Map<string, number> | null>>({});
  const times = snapshot ? halfHours(snapshot) : [];
  const slot = picked && picked.session === session ? picked.slot : undefined;
  const found = (at: number) => loaded[`${session} ${at}`];
  const prices = slot === undefined ? undefined : found(slot);
  // An empty or failed answer is asked for again; a downloaded half hour is not.
  const cached = !!prices?.size;
  const ready = slot === undefined || cached;
  // Keeping the last board while the next downloads leaves its opened panels open.
  const onScreen = !ready && prices === undefined ? picked?.from : slot;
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
    // A new sweep retries a half hour that had nothing to show.
  }, [session, slot, cached, snapshot?.cutoff]);

  if (!snapshot) return <p role="status">No private snapshot has been published yet.</p>;
  const timeOf = (at: number | undefined) => (at === undefined ? snapshot.cutoff : times[at] ?? snapshot.cutoff);
  const at = timeOf(onScreen);
  const onScreenPrices = onScreen === undefined ? undefined : found(onScreen);
  const shown = onScreen === undefined ? rows : onScreenPrices?.size ? rowsAt(rows, onScreenPrices) : undefined;
  const then = { ...snapshot, cutoff: at };
  const moves = shown && sectorMoves(shown, baselines, then);
  // A sector too thinly priced at this time has no button left to unpress it.
  const only = moves?.sectors.some((entry) => entry.sector === sector) ? sector : "";
  const latest = onScreen === undefined;
  return (
    <>
      <p>
        <label htmlFor="time-machine">
          Time on {formatDay(snapshot.session_date)}: <b>{formatTime(timeOf(slot))}{slot === undefined && " (latest)"}</b>
        </label>
      </p>
      <input id="time-machine" type="range" className="time-slider" min={0} max={times.length} step={1}
        value={slot ?? times.length} disabled={times.length === 0} aria-valuetext={formatTime(timeOf(slot))}
        onChange={(event) => {
          const next = Number(event.target.value);
          // The right end means "latest", so it keeps following new prices.
          setPicked(next < times.length ? { session: snapshot.session_date, slot: next, from: onScreen } : undefined);
        }} />
      <p className="chart-note">
        {times.length === 0 ? "The first half hour of this session is not over yet."
          : "Earlier times show each stock’s last collected five-minute price in the half hour before, not the official price."}
      </p>
      {!ready && <p role="status">{prices === null ? "Prices for this time are unavailable right now."
        : prices ? "No prices were collected in that half hour."
        : "Loading that time’s prices…"}</p>}
      {shown && (!moves ? <p role="status">{baselines === undefined ? "Loading comparison prices…" : "These stocks cannot be compared with the last close at this time."}</p>
        : <>
          {/* The day's line carries no times, so it is drawn only for the latest prices. */}
          <MarketPulse rows={shown} baselines={baselines} snapshot={then} history={latest ? history : null} />
          <SectorStrip rows={shown} baselines={baselines} snapshot={then} sector={only} onSector={setSector} />
          <StockBlocks rows={shown} baselines={baselines} history={latest ? history : null} snapshot={then} sector={only} />
          <MoversBoard note={`Biggest moves since the last close, at ${formatTime(at)}`}
            rows={shown.filter((row) => !only || row.sector === only).map((row) => (
              { ...row, change_pct: moves.changes.get(row.symbol) ?? null }
            ))} />
        </>)}
    </>
  );
}
