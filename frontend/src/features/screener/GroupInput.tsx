import { useState } from "react";
import { GROUP_NAME_LIMIT } from "./watchlist";

export const GROUP_LIST_ID = "watchlist-group-names";

/** A row's group name, saved when the field is left or Enter is pressed. */
export default function GroupInput({ symbol, group, onSave }: {
  symbol: string;
  group: string;
  onSave: (name: string, focusInRow: boolean) => void;
}) {
  const [draft, setDraft] = useState(group);
  // Adjusted while rendering, so another tab's change shows without losing focus.
  const [saved, setSaved] = useState(group);
  if (saved !== group) {
    setSaved(group);
    setDraft(group);
  }
  const save = (focusInRow: boolean) => {
    if (draft.trim() !== group) onSave(draft, focusInRow);
  };
  return (
    <input className="group-input" aria-label={`Group for ${symbol}`} list={GROUP_LIST_ID}
      maxLength={GROUP_NAME_LIMIT} value={draft} onChange={(event) => setDraft(event.target.value)}
      // Tab leaves the field for this row's button, which goes with the row.
      onBlur={(event) => save(event.currentTarget.closest("tr")?.contains(event.relatedTarget) ?? false)}
      onKeyDown={(event) => event.key === "Enter" && save(true)} />
  );
}
