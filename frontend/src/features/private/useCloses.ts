import { useEffect, useState } from "react";
import { readDailyCloses, type Day } from "./backtest";
import { supabase } from "./client";

/** Every stock's close for each stored session: undefined while loading, null if unreadable. */
export function useCloses(cutoff: string | undefined): Day[] | null | undefined {
  const [days, setDays] = useState<Day[] | null>();
  useEffect(() => {
    let current = true;
    // A failed reload keeps what is already shown.
    const done = (next: Day[] | null) => {
      if (current) setDays((shown) => next ?? shown ?? null);
    };
    supabase.from("private_daily_closes").select("session_date, cutoff, closes").then(
      (result) => done(result.error ? null : readDailyCloses(result.data)),
      () => done(null),
    );
    return () => {
      current = false;
    };
  }, [cutoff]);
  return days;
}

/** The same closes for a view of its own: a failed load says so and can be tried again. */
export function useViewCloses(cutoff: string | undefined, newest?: number) {
  const [days, setDays] = useState<Day[] | null>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    const done = (next: Day[] | null) => {
      if (current) setDays(next);
    };
    const closes = supabase.from("private_daily_closes").select("session_date, cutoff, closes");
    (newest === undefined ? closes : closes.order("session_date", { ascending: false }).limit(newest)).then(
      (result) => done(result.error ? null : readDailyCloses(result.data)),
      () => done(null),
    );
    return () => {
      current = false;
    };
  }, [cutoff, attempt, newest]);
  return {
    days,
    retry: () => {
      setDays(undefined);
      setAttempt(attempt + 1);
    },
  };
}
