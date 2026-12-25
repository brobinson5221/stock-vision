import { useState } from "react";
import { parseTarget, targetDistance } from "./watchlist";

/** A row's target price, saved when the field is left or Enter is pressed, and how far the price is from it. */
export default function TargetInput({ symbol, price, target, onSave }: {
  symbol: string;
  price: number | null;
  target: number | undefined;
  onSave: (target: number | undefined) => void;
}) {
  const saved = target?.toString() ?? "";
  const [draft, setDraft] = useState(saved);
  const [invalid, setInvalid] = useState(false);
  // Adjusted while rendering, so another tab's change shows without losing focus.
  const [last, setLast] = useState(saved);
  if (last !== saved) {
    setLast(saved);
    setDraft(saved);
    setInvalid(false);
  }
  const save = () => {
    const next = parseTarget(draft);
    setInvalid(next === null);
    if (next === null) return;
    setDraft(next?.toString() ?? "");
    if (next !== target) onSave(next);
  };
  const distanceId = `target-distance-${symbol}`;
  return (
    <>
      <input className="group-input target-input" inputMode="decimal" aria-label={`Target price for ${symbol}`}
        aria-invalid={invalid || undefined} aria-describedby={distanceId} value={draft}
        onChange={(event) => setDraft(event.target.value)} onBlur={save}
        onKeyDown={(event) => event.key === "Enter" && save()} />
      {invalid ? <span key="error" className="bar-time" id={distanceId} role="alert">Enter a price above 0</span> : (
        <span key="distance" className="bar-time" id={distanceId}>
          {target === undefined ? "" : price === null ? "No price to compare" : targetDistance(price, target)}
        </span>
      )}
    </>
  );
}
