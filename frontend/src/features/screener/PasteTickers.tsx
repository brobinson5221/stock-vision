import { useState } from "react";
import { pasteTickers, WATCHLIST_LIMIT } from "./watchlist";

/** A box for adding many tickers at once. What could not be added stays in it. */
export default function PasteTickers({ watchlist, known, onAdd }: {
  watchlist: readonly string[];
  /** The tickers the page can show. */
  known: readonly string[];
  onAdd: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const [result, setResult] = useState("");
  return (
    <details className="panel paste-tickers">
      <summary>Paste tickers</summary>
      <form onSubmit={(event) => {
        event.preventDefault();
        const { next, added, already, notFound, noRoom } = pasteTickers(watchlist, draft, known);
        if (added.length > 0) onAdd(next);
        setDraft([...notFound, ...noRoom].join(" "));
        setResult([
          `Added ${added.length}.`,
          already.length > 0 && `Already watched: ${already.length}.`,
          notFound.length > 0 && `Not found: ${notFound.join(", ")}.`,
          noRoom.length > 0 && `No room (the limit is ${WATCHLIST_LIMIT}): ${noRoom.join(", ")}.`,
        ].filter(Boolean).join(" "));
      }}>
        <textarea aria-label="Tickers to add" rows={3} placeholder="AAPL, MSFT NVDA" value={draft}
          onChange={(event) => setDraft(event.target.value)} />
        <button type="submit" disabled={!draft.trim() || known.length === 0}>Add to watchlist</button>
      </form>
      <p role="status">{result}</p>
    </details>
  );
}
