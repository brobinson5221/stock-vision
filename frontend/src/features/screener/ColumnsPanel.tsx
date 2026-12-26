import { useState, type MouseEvent } from "react";
import { arrange, PIN_LIMIT, type Column, type Layout } from "./csv";

/** Move and pin the table's columns. Symbol always stays first. */
export default function ColumnsPanel({ columns, layout, onChange }: {
  /** The screen's columns in their default order. */
  columns: readonly Column[];
  layout?: Layout;
  onChange: (change: (current: Layout | undefined) => Layout | undefined) => void;
}) {
  const [moved, setMoved] = useState("");
  const shown = arrange(columns, layout);
  const movable = shown.columns.slice(1);

  function update(event: MouseEvent<HTMLButtonElement>, note: string, change: (now: ReturnType<typeof arrange>) => Layout) {
    const button = event.currentTarget;
    if (button.getAttribute("aria-disabled") === "true") return;
    onChange((current) => change(arrange(columns, current)));
    setMoved(note);
    // Reordering the list can move the pressed button out from under the keyboard.
    setTimeout(() => button.focus());
  }

  const saved = (now: ReturnType<typeof arrange>): Layout => ({
    order: now.columns.slice(1).map(({ key }) => key),
    pinned: now.columns.slice(1, now.pinned + 1).map(({ key }) => key),
  });

  const move = (key: string, by: number) => (now: ReturnType<typeof arrange>) => {
    const { order, pinned } = saved(now);
    const from = order.indexOf(key);
    order.splice(from, 1);
    order.splice(from + by, 0, key);
    return { order, pinned };
  };

  const toggle = (key: string) => (now: ReturnType<typeof arrange>) => {
    const { order, pinned } = saved(now);
    return { order, pinned: pinned.includes(key) ? pinned.filter((other) => other !== key) : [...pinned, key] };
  };

  return (
    <details className="panel columns-panel">
      <summary>Columns</summary>
      <p>Symbol stays first. Up to {PIN_LIMIT} more can be pinned beside it, as far as the screen has room.</p>
      <ul>
        {movable.map(({ key, label }, index) => {
          const isPinned = index < shown.pinned;
          // A column moves within the pinned ones or within the rest.
          const first = index === (isPinned ? 0 : shown.pinned);
          const last = index === (isPinned ? shown.pinned : movable.length) - 1;
          return (
            <li key={key}>
              <span>{label}</span>
              <button type="button" aria-label={`Move left: ${label}`} aria-disabled={first}
                onClick={(event) => update(event, `${label} moved left, now column ${index + 1}.`, move(key, -1))}>
                Move left
              </button>
              <button type="button" aria-label={`Move right: ${label}`} aria-disabled={last}
                onClick={(event) => update(event, `${label} moved right, now column ${index + 3}.`, move(key, 1))}>
                Move right
              </button>
              <button type="button" aria-label={`Pin: ${label}`} aria-pressed={isPinned}
                aria-disabled={!isPinned && shown.pinned >= PIN_LIMIT}
                onClick={(event) => update(event, `${label} ${isPinned ? "unpinned" : "pinned"}.`, toggle(key))}>
                Pin
              </button>
            </li>
          );
        })}
      </ul>
      <button type="button" onClick={() => {
        onChange(() => undefined);
        setMoved("Columns reset.");
      }}>
        Reset columns
      </button>
      <span className="visually-hidden" aria-live="polite">{moved}</span>
    </details>
  );
}

/** What each column on the screen means. Column names themselves sort, so this has its own button. */
export function AboutColumns({ columns }: { columns: readonly { label: string; about?: string }[] }) {
  return (
    <details className="panel about-columns">
      <summary>About the columns</summary>
      <dl>
        {columns.map(({ label, about }) => about && (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{about}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
