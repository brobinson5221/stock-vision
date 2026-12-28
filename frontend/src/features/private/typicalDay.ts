// A stock's average day, for the stock page. No imports, so node can test it.

/** The stored times each average is taken at, New York time. */
export const MARKS = [
  "9:35", "10:00", "10:30", "11:00", "11:30", "12:00", "12:30",
  "1:00", "1:30", "2:00", "2:30", "3:00", "3:30", "3:55",
];

/** Fewer full days than this say more about chance than about the stock. */
export const FEWEST_DAYS = 20;

export interface TypicalDay {
  days: number;
  /** Average percent from the day's first price, one for each of MARKS; empty with no days. */
  moves: number[];
}

/** Null on anything unexpected, so the page says the typical day is unavailable. */
export function readTypicalDay(rows: unknown): TypicalDay | null {
  if (!Array.isArray(rows)) return null;
  if (rows.length === 0) return { days: 0, moves: [] };
  if (rows.length !== MARKS.length) return null;
  const moves: number[] = [];
  let days = 0;
  for (const row of rows as Record<string, unknown>[]) {
    const { mark, days: count, move } = row ?? {};
    if (typeof mark !== "number" || !Number.isInteger(mark) || mark < 0 || mark >= MARKS.length ||
      moves[mark] !== undefined || typeof count !== "number" || !Number.isInteger(count) || count < 1 ||
      (days && count !== days) || typeof move !== "number" || !Number.isFinite(move)) return null;
    days = count;
    moves[mark] = move;
  }
  return { days, moves };
}

/** The strongest and weakest step between two neighbouring marks. */
export function stretches(moves: readonly number[]) {
  const steps = moves.slice(1).map((move, index) =>
    ({ from: MARKS[index], to: MARKS[index + 1], move: move - moves[index] }));
  return {
    best: steps.reduce((best, step) => (step.move > best.move ? step : best)),
    worst: steps.reduce((worst, step) => (step.move < worst.move ? step : worst)),
  };
}
