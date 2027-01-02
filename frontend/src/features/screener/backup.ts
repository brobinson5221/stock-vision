// A backup file of what this browser saves. Restoring only adds: nothing saved here is changed or removed.
import { cleanHome, HOME_KEY, HOME_LIMIT } from "../private/home.ts";
import { cleanGuesses, GUESS_LIMIT, GUESSES_KEY } from "../private/guesses.ts";
import {
  cleanMarks, cleanOpened, MARKS_KEY, MARKS_LIMIT, OPENED_KEY, OPENED_LIMIT, type Mark,
} from "../private/year.ts";
import { cleanFilters, FILTER_LIMIT, FILTERS_KEY } from "./filters.ts";
import { cleanJournal, entryId, JOURNAL_KEY, JOURNAL_LIMIT, withAnswer, type JournalEntry } from "./journal.ts";
import {
  cleanDates, cleanDropped, DROPPED_KEY, cleanGroups, cleanNoteDays, NOTE_DAYS_KEY, cleanNotes, cleanResearch, cleanTargets, cleanWatchlist, DATES_KEY, GROUPS_KEY, NOTES_KEY,
  RESEARCH_KEY, RESEARCH_LIMIT, TARGETS_KEY, WATCHLIST_KEY, WATCHLIST_LIMIT,
} from "./watchlist.ts";

interface Section {
  name: string;
  noun: readonly [one: string, many: string];
  key: string;
  limit: number;
  /** Stored as an array, not a record. */
  list: boolean;
  /** The stored value as cleaned [id, value] pairs. */
  entries: (value: unknown) => [string, unknown][];
  stored: (entries: [string, unknown][]) => unknown;
  /** The one change a restore may make to a saved entry: adding what it lacks, or nothing (undefined). */
  fill?: { noun: Section["noun"]; merge: (mine: unknown, theirs: unknown) => unknown };
  /** Kept only for tickers that end up in the watchlist. */
  watched?: boolean;
}

const values = (entries: [string, unknown][]) => entries.map(([, value]) => value);

// To back up something else the browser keeps, add it here. The watchlist stays first.
const SECTIONS: readonly Section[] = [
  {
    name: "watchlist", noun: ["stock", "stocks"], key: WATCHLIST_KEY, limit: WATCHLIST_LIMIT, list: true,
    entries: (value) => cleanWatchlist(value).map((symbol) => [symbol, symbol]), stored: values,
  },
  {
    name: "groups", noun: ["group", "groups"], key: GROUPS_KEY, limit: WATCHLIST_LIMIT, list: false,
    entries: (value) => Object.entries(cleanGroups(value)), stored: Object.fromEntries, watched: true,
  },
  {
    name: "notes", noun: ["note", "notes"], key: NOTES_KEY, limit: WATCHLIST_LIMIT, list: false,
    entries: (value) => Object.entries(cleanNotes(value)), stored: Object.fromEntries, watched: true,
  },
  {
    name: "noteDays", noun: ["note date", "note dates"], key: NOTE_DAYS_KEY, limit: WATCHLIST_LIMIT, list: false,
    entries: (value) => Object.entries(cleanNoteDays(value)), stored: Object.fromEntries, watched: true,
  },
  {
    name: "targets", noun: ["target price", "target prices"], key: TARGETS_KEY, limit: WATCHLIST_LIMIT, list: false,
    entries: (value) => Object.entries(cleanTargets(value)), stored: Object.fromEntries, watched: true,
  },
  {
    name: "dates", noun: ["look-again date", "look-again dates"], key: DATES_KEY, limit: WATCHLIST_LIMIT, list: false,
    entries: (value) => Object.entries(cleanDates(value)), stored: Object.fromEntries, watched: true,
  },
  {
    name: "research", noun: ["research answer", "research answers"], key: RESEARCH_KEY, limit: RESEARCH_LIMIT,
    list: false, entries: (value) => Object.entries(cleanResearch(value)), stored: Object.fromEntries,
  },
  {
    name: "filters", noun: ["saved filter", "saved filters"], key: FILTERS_KEY, limit: FILTER_LIMIT, list: true,
    entries: (value) => cleanFilters(value).map((filter) => [filter.name, filter]), stored: values,
  },
  {
    name: "dropped", noun: ["removed stock", "removed stocks"], key: DROPPED_KEY, limit: WATCHLIST_LIMIT, list: false,
    entries: (value) => Object.entries(cleanDropped(value)), stored: Object.fromEntries,
  },
  {
    name: "guesses", noun: ["up or down pick", "up or down picks"], key: GUESSES_KEY, limit: GUESS_LIMIT, list: false,
    entries: (value) => Object.entries(cleanGuesses(value)), stored: Object.fromEntries,
  },
  {
    name: "opened", noun: ["opened stock", "opened stocks"], key: OPENED_KEY, limit: OPENED_LIMIT, list: false,
    entries: (value) => Object.entries(cleanOpened(value)), stored: Object.fromEntries,
    fill: {
      noun: ["opened stock's days", "opened stocks' days"],
      merge: (mine, theirs) => {
        const days = [...new Set([...mine as string[], ...theirs as string[]])].sort();
        return days.length > (mine as string[]).length ? days : undefined;
      },
    },
  },
  {
    name: "journalResults", noun: ["journal result", "journal results"], key: MARKS_KEY, limit: MARKS_LIMIT, list: false,
    entries: (value) => Object.entries(cleanMarks(value)), stored: Object.fromEntries,
    fill: {
      noun: ["newer journal result", "newer journal results"],
      merge: (mine, theirs) => ((theirs as Mark).day > (mine as Mark).day ? theirs : undefined),
    },
  },
  {
    name: "home", noun: ["opening page pick", "opening page picks"], key: HOME_KEY, limit: HOME_LIMIT, list: true,
    entries: (value) => cleanHome(value).map((id) => [id, id]), stored: values,
  },
  {
    name: "journal", noun: ["journal entry", "journal entries"], key: JOURNAL_KEY, limit: JOURNAL_LIMIT, list: true,
    entries: (value) => cleanJournal(value).map((entry) => [entryId(entry), entry]), stored: values,
    fill: {
      noun: ["journal answer", "journal answers"],
      merge: (mine, theirs) => withAnswer(mine as JournalEntry, theirs as JournalEntry),
    },
  },
];

const APP = "stock-vision-backup";
export const BACKUP_SIZE_LIMIT = 5_000_000;

type Store = Pick<Storage, "getItem" | "setItem">;

/** The saved value of a section; missing or damaged data reads as empty, as on screen. */
function saved(storage: Store, { key, entries }: Section) {
  try {
    return entries(JSON.parse(storage.getItem(key) ?? "null"));
  } catch {
    return entries(undefined);
  }
}

const counted = (count: number, [one, many]: Section["noun"]) => `${count} ${count === 1 ? one : many}`;

/** The file's text, and what is in it. */
export function makeBackup(storage: Store): { text: string; summary: string } {
  const read = SECTIONS.map((section) => [section, saved(storage, section)] as const);
  return {
    text: JSON.stringify({
      app: APP,
      version: 1,
      data: Object.fromEntries(read.map(([section, entries]) => [section.name, section.stored(entries)])),
    }, null, 2),
    summary: read.map(([{ noun }, entries]) => counted(entries.length, noun)).join(", "),
  };
}

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Checks the whole file before writing anything, and says what happened. */
export function restoreBackup(storage: Store, text: string): { ok: boolean; message: string } {
  const refuse = (why: string) => ({ ok: false, message: `${why} Nothing was changed.` });
  let file: unknown;
  try {
    file = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return refuse("That file isn't a Stock Vision backup.");
  }
  if (!record(file) || file.app !== APP || !record(file.data)) return refuse("That file isn't a Stock Vision backup.");
  if (file.version !== 1) return refuse("That backup is from a newer version of this page.");
  const data = file.data;
  if (SECTIONS.some(({ name, list }) => name in data && !(list ? Array.isArray(data[name]) : record(data[name])))) {
    return refuse("That backup is damaged.");
  }

  const added: string[] = [];
  let kept = 0;
  let left = 0;
  let watched = new Set<string>();
  const writes: [string, string][] = [];
  for (const section of SECTIONS) {
    const current = saved(storage, section);
    const merged = new Map(current);
    const raw = data[section.name];
    let filled = 0;
    const incoming = section.entries(raw);
    left += (Array.isArray(raw) ? raw.length : record(raw) ? Object.keys(raw).length : 0) - incoming.length;
    for (const [id, value] of incoming) {
      if (merged.has(id)) {
        const more = section.fill?.merge(merged.get(id), value);
        if (more !== undefined) {
          merged.set(id, more);
          filled += 1;
        } else if (JSON.stringify(merged.get(id)) !== JSON.stringify(value)) kept += 1;
      } else if (merged.size >= section.limit || section.watched && !watched.has(id)) {
        left += 1;
      } else {
        merged.set(id, value);
      }
    }
    if (section.name === "watchlist") watched = new Set(merged.keys());
    if (merged.size > current.length) added.push(counted(merged.size - current.length, section.noun));
    if (section.fill && filled > 0) added.push(counted(filled, section.fill.noun));
    if (merged.size > current.length || filled > 0) {
      writes.push([section.key, JSON.stringify(section.stored([...merged]))]);
    }
  }

  try {
    for (const [key, value] of writes) storage.setItem(key, value);
  } catch {
    return { ok: false, message: "This browser wouldn't save everything in the file. Nothing you had was removed." };
  }
  const unknown = Object.keys(data).some((name) => !SECTIONS.some((section) => section.name === name));
  return {
    ok: true,
    message: [
      added.length ? `Added ${added.join(", ")}.` : "Nothing new to add.",
      kept > 0 && `Kept what you had for ${counted(kept, ["entry that differs", "entries that differ"])} from the file.`,
      left > 0 && `Left out ${counted(left, ["entry that was invalid or did not fit", "entries that were invalid or did not fit"])}.`,
      unknown && "The file also holds data this version of the page can't restore.",
    ].filter(Boolean).join(" "),
  };
}
