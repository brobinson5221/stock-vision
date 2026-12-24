import { useState } from "react";
import { GROUP_NAME_LIMIT, NOTE_LIMIT } from "./watchlist";

export const GROUP_LIST_ID = "watchlist-group-names";

/** A row's group name or note, saved when the field is left or Enter is pressed. */
export default function GroupInput({ symbol, group, note = false, onSave }: {
  symbol: string;
  /** The saved text. */
  group: string;
  note?: boolean;
  /** `next` says where focus is heading, since a save can remove it. */
  onSave: (name: string, next: "table" | "outside") => void;
}) {
  const [draft, setDraft] = useState(group);
  // Adjusted while rendering, so another tab's change shows without losing focus.
  const [saved, setSaved] = useState(group);
  if (saved !== group) {
    setSaved(group);
    setDraft(group);
  }
  const save = (input: HTMLInputElement, next: EventTarget | null) => {
    if (draft.trim() === group) return;
    onSave(draft, next instanceof Node && input.closest("table")?.contains(next) ? "table" : "outside");
  };
  return (
    <input className={note ? "group-input note-input" : "group-input"}
      aria-label={`${note ? "Note" : "Group"} for ${symbol}`} list={note ? undefined : GROUP_LIST_ID}
      title={note ? group || undefined : undefined}
      maxLength={note ? NOTE_LIMIT : GROUP_NAME_LIMIT} value={draft} onChange={(event) => setDraft(event.target.value)}
      onBlur={(event) => save(event.currentTarget, event.relatedTarget)}
      onKeyDown={(event) => event.key === "Enter" && save(event.currentTarget, event.currentTarget)} />
  );
}
