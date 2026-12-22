// Stored closes behind the two sparkline columns. No imports, so node can test it.

export interface History {
  today: number[];
  week: number[];
  /** The session of each week value, 1 for the latest. */
  weekDays: number[];
}

export interface Histories {
  session_date: string;
  bySymbol: Map<string, History>;
}

const numbers = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every((item) => typeof item === "number" && item > 0);

/** Null on anything unexpected: the page then says the lines are unavailable, and prices still show. */
export function readHistory(values: unknown): Histories | null {
  if (!Array.isArray(values)) return null;
  const bySymbol = new Map<string, History>();
  let session_date = "";
  for (const value of values as Record<string, unknown>[]) {
    const { symbol, today, week, week_days: weekDays } = value ?? {};
    if (typeof symbol !== "string" || typeof value.session_date !== "string" || !numbers(today) ||
      !numbers(week) || !numbers(weekDays) || weekDays.length !== week.length) return null;
    session_date = value.session_date;
    bySymbol.set(symbol, { today, week, weekDays });
  }
  return { session_date, bySymbol };
}

/** Percent change from the first value to the last; null with fewer than two. */
export function change(values: readonly number[]): number | null {
  if (values.length < 2) return null;
  return Math.round(((values[values.length - 1] - values[0]) / values[0]) * 10000) / 100;
}

export interface Line {
  points: string;
  /** The height of the first value, for the dashed level. */
  first: number;
  end: { x: number; y: number };
  /** Where each later session starts. */
  breaks: number[];
}

export function line(values: readonly number[], days: readonly number[], width: number, height: number): Line {
  const low = Math.min(...values);
  const range = Math.max(...values) - low;
  const x = (index: number) => Math.round((2 + ((width - 4) * index) / (values.length - 1)) * 10) / 10;
  const y = (value: number) =>
    range === 0 ? height / 2 : Math.round((2 + (height - 4) * (1 - (value - low) / range)) * 10) / 10;
  return {
    points: values.map((value, index) => `${x(index)},${y(value)}`).join(" "),
    first: y(values[0]),
    end: { x: x(values.length - 1), y: y(values[values.length - 1]) },
    breaks: days.flatMap((day, index) => (index > 0 && day !== days[index - 1] ? [x(index)] : [])),
  };
}
