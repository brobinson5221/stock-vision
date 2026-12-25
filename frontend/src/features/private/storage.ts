// How full the free 500 MB database is, and where it should level off.
const MB = 1024 * 1024;
const LIMIT = 500 * MB;
// The collector keeps 90 days of sweeps, about 63 sessions, so their space stops growing there.
const KEPT_SESSIONS = 63;

export interface Storage { text: string; warn: boolean }

export function describeStorage(row: unknown): Storage | null {
  const { bytes, snapshot_bytes, sessions } = (row ?? {}) as Record<string, unknown>;
  if (typeof bytes !== "number" || typeof snapshot_bytes !== "number" || typeof sessions !== "number"
    || bytes <= 0) return null;
  const used = `Database: ${Math.round(bytes / MB)} MB of the free 500 MB used.`;
  if (bytes >= LIMIT) return { text: `${used} It is over the limit.`, warn: true };
  if (sessions < 1) return { text: used, warn: false };
  // shortcut: only the sweeps are projected; the other tables are tiny or one row per stock.
  const perSession = snapshot_bytes / sessions;
  const level = bytes + Math.max(0, KEPT_SESSIONS - sessions) * perSession;
  if (level < LIMIT) {
    return {
      text: `${used} With 90 days of prices kept, it should level off near ${Math.round(level / MB)} MB.`,
      warn: bytes >= LIMIT * 0.8,
    };
  }
  const left = Math.ceil((LIMIT - bytes) / perSession);
  return { text: `${used} It would fill in about ${left} more trading sessions.`, warn: true };
}
