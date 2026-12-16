import { useRef, useState } from "react";
import type { StockQuery } from "./api";
import { cleanFilters, FILTER_LIMIT, FILTERS_KEY, saveFilter, type SavedFilter } from "./filters";
import { useStored } from "./useStored";

export default function SavedFilters({ query, onApply }: {
  query: StockQuery;
  onApply: (saved: SavedFilter) => void;
}) {
  const [filters, update, saveFailed] = useStored(FILTERS_KEY, cleanFilters);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const nameInput = useRef<HTMLInputElement>(null);

  // Cleared first, so saying the same thing twice is still announced.
  function announce(message: string) {
    setNote("");
    setTimeout(() => setNote(message), 50);
  }

  function save() {
    const entry = name.trim();
    if (!entry) {
      announce("Type a name first.");
      return;
    }
    const { q, sector, ranges, sortBy, sortDir } = query;
    // Judged on the list update() hands over: another tab may have filled the last place.
    let kept = false;
    update((current) => {
      const next = saveFilter(current, { name: entry, q, sector, ranges, sortBy, sortDir });
      kept = next.some((saved) => saved.name === entry);
      return next;
    });
    if (!kept) {
      announce(`You have ${FILTER_LIMIT} saved filters. Delete one first.`);
      return;
    }
    setName("");
    announce(`Saved ${entry}.`);
  }

  return (
    <details className="panel saved-filters">
      <summary>Saved filters</summary>
      <p>Saves the search, sector, ranges, and sort. The same name replaces.</p>
      <form onSubmit={(event) => {
        event.preventDefault();
        save();
      }}>
        <label htmlFor="filter-name">Name</label>
        <input id="filter-name" ref={nameInput} maxLength={60} value={name}
          onChange={(event) => setName(event.target.value)} />
        <button type="submit">Save filter</button>
      </form>
      {filters.length === 0 ? <p>Nothing saved yet.</p> : (
        <ul>
          {filters.map((saved) => (
            <li key={saved.name}>
              <span>{saved.name}</span>
              <button type="button" aria-label={`Apply: ${saved.name}`} onClick={() => {
                onApply(saved);
                announce(`Applied ${saved.name}.`);
              }}>
                Apply
              </button>
              <button type="button" aria-label={`Delete: ${saved.name}`} onClick={() => {
                update((current) => current.filter((other) => other.name !== saved.name));
                announce(`Deleted ${saved.name}.`);
                nameInput.current?.focus(); // The pressed button goes with its row.
              }}>
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
      <p role="status" className="note">{note}</p>
      {saveFailed && <p role="alert">This browser wouldn't save your filters.</p>}
    </details>
  );
}
