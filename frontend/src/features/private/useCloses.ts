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
