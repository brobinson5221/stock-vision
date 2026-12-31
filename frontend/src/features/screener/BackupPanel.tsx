import { useState } from "react";
import { BACKUP_SIZE_LIMIT, makeBackup, restoreBackup } from "./backup";
import { browserStorage } from "./watchlist";

const BLOCKED = "This browser is blocking saved data, so there is nothing to back up or restore.";

export default function BackupPanel() {
  const [note, setNote] = useState("");

  // Cleared first, so saying the same thing twice is still announced.
  function announce(message: string) {
    setNote("");
    setTimeout(() => setNote(message), 50);
  }

  function save() {
    const storage = browserStorage();
    if (!storage) return announce(BLOCKED);
    const { text, summary } = makeBackup(storage);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    link.download = `stock-vision-backup-${new Date().toLocaleDateString("en-CA")}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
    announce(`Backup holds ${summary}.`);
  }

  async function restore(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = ""; // So the same file can be chosen again.
    if (!file) return;
    const storage = browserStorage();
    if (!storage) return announce(BLOCKED);
    if (file.size > BACKUP_SIZE_LIMIT) return announce("That file is too big to be a backup. Nothing was changed.");
    try {
      const { message } = restoreBackup(storage, await file.text());
      // Everything that shows saved data already rereads it on this event, sent by other tabs.
      window.dispatchEvent(new StorageEvent("storage", { key: null }));
      announce(message);
    } catch {
      announce("That file couldn't be read. Nothing was changed.");
    }
  }

  return (
    <details className="panel">
      <summary>Backup</summary>
      <p>
        Saves your watchlist, groups, notes, target prices, look-again dates, research answers, saved filters, removed stocks, up or down picks, opening page picks, and decision journal to a file.
        Restoring adds what is missing and keeps what you already have.
      </p>
      <button type="button" onClick={save}>Save backup file</button>{" "}
      <label>Restore from a file{" "}
        <input type="file" accept=".json,application/json" onChange={(event) => restore(event.target)} />
      </label>
      <p role="status" className="note">{note}</p>
    </details>
  );
}
