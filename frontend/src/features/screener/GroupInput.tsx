import { useState } from "react";
import { GROUP_NAME_LIMIT } from "./watchlist";

export const GROUP_LIST_ID = "watchlist-group-names";

/** A row's group name, saved when the field is left or Enter is pressed. */
export default function GroupInput({ symbol, group, onSave }: {
  symbol: string;
  group: string;
  onSave: (name: string) => void;
}) {
  const [draft, setDraft] = useState(group);
  // Adjusted while rendering, so another tab's change shows without losing focus.
  const [saved, setSaved] = useState(group);
  if (saved !== group) {
    setSaved(group);
    setDraft(group);
  }
  const save = () => {
    if (draft.trim() !== group) onSave(draft);
  };
  return (
    <input className="group-input" aria-label={`Group for ${symbol}`} list={GROUP_LIST_ID}
      maxLength={GROUP_NAME_LIMIT} value={draft} onChange={(event) => setDraft(event.target.value)}
      onBlur={save} onKeyDown={(event) => event.key === "Enter" && save()} />
  );
}
