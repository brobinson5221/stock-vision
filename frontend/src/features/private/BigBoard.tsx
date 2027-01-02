import { useEffect, useRef } from "react";
import MoversBoard from "../screener/MoversBoard";
import type { ScreenerRow } from "../screener/browse";
import { baselineFor, changeNote, withChange, type Baselines } from "./changes";
import { indexRows, type PrivateSnapshot } from "./data";
import { formatDay, formatTime, type Freshness } from "./market";
import { marketPulse } from "./pulse";
import "./bigBoard.css";

/** A full-screen summary for a second monitor. The page behind keeps reloading, so this does too. */
export default function BigBoard({ rows, baselines, snapshot, freshness, unavailable, onClose }: {
  rows: readonly ScreenerRow[];
  baselines: Baselines | null | undefined;
  snapshot: PrivateSnapshot | null;
  freshness: Freshness;
  /** The last reload failed. */
  unavailable: boolean;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    // In full screen the browser takes Escape for itself, so leaving full screen closes the board.
    const left = () => {
      if (!document.fullscreenElement) dialog.current?.close();
    };
    document.addEventListener("fullscreenchange", left);
    return () => document.removeEventListener("fullscreenchange", left);
  }, []);

  const old = unavailable || freshness.stale || freshness.previousSession;
  const close = baselineFor(baselines, "close", snapshot);
  const pulse = marketPulse(rows, baselines, snapshot, undefined);
  return (
    <dialog ref={dialog} className={old ? "big-board old" : "big-board"} aria-labelledby="big-board-heading"
      onClose={() => {
        if (document.fullscreenElement) void document.exitFullscreen();
        onClose();
      }}>
      <header>
        <h2 id="big-board-heading">S&P 500</h2>
        {snapshot && <p>
          As of <time dateTime={snapshot.cutoff}>{formatDay(snapshot.session_date)} {formatTime(snapshot.cutoff)}</time>
        </p>}
        <button type="button" onClick={() => dialog.current?.close()}>Close big board</button>
      </header>
      {old && <p className="big-board-old" role="alert">
        Not current prices.{unavailable && " The last reload failed."}
      </p>}
      <p className="big-board-status">{freshness.message}</p>
      {pulse && <p className="pulse-counts">
        <b className="gain">▲ {pulse.up} up</b> <b className="loss">▼ {pulse.down} down</b>{" "}
        <span>{pulse.flat} unchanged</span>{pulse.missing > 0 && <span> {pulse.missing} not compared</span>}
      </p>}
      {close
        // A stock whose last bar is old would show an old price beside the others.
        ? <MoversBoard rows={withChange(indexRows(rows).filter((row) => !row.older_bar), close)} note={changeNote("close", close)} />
        : <p>{baselines === undefined ? "Loading comparison prices…" : "Comparison prices are unavailable right now."}</p>}
    </dialog>
  );
}
