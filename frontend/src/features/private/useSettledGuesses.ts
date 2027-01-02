import { useEffect, useState } from "react";
import { useStored } from "../screener/useStored";
import { readDailyCloses } from "./backtest";
import { supabase } from "./client";
import { cleanGuesses, GUESSES_KEY, SETTLE, settle } from "./guesses";
import { sessionOn } from "./market";
import { splitsAreOld, type Splits } from "./splits";

/** The saved picks, scored from the stored closes as each becomes answerable. */
export function useSettledGuesses(
  rows: readonly { symbol: string }[], splits: Splits | null | undefined, now: number, cutoff: string | undefined,
) {
  const [guesses, update, saveFailed] = useStored(GUESSES_KEY, cleanGuesses);
  const [failed, setFailed] = useState(false);
  // When the closing prices on hand were read; 0 before any arrive.
  const [checked, setChecked] = useState(0);
  // Closing prices are only fetched while a pick's session has ended without them.
  const waiting = Object.entries(guesses).some(([id, { change }]) => {
    const session = sessionOn(id.split(" ")[1]);
    return change === undefined && session !== null && session !== "unavailable" && session.close + SETTLE < now;
  });
  // A split could be read as a crash, so nothing is scored without a current list.
  const usable = splits && !splitsAreOld(splits, now) ? splits : undefined;

  useEffect(() => {
    if (!waiting || !usable) return;
    let current = true;
    const fetched = Date.now();
    supabase.from("private_daily_closes").select("session_date, cutoff, closes").then((result) => {
      if (!current) return;
      const days = result.error ? null : readDailyCloses(result.data);
      setFailed(!days);
      if (!days) return;
      const listed = new Set(rows.map((row) => row.symbol));
      update((saved) => settle(saved, days, fetched, usable, listed));
      setChecked(fetched);
    }, () => {
      if (current) setFailed(true);
    });
    return () => {
      current = false;
    };
    // Not `rows`, which is new after every reload: a new sweep (`cutoff`) is when the closes can have changed.
  }, [waiting, cutoff, usable, update]);

  return { guesses, update, saveFailed, failed, checked, waiting, needsSplits: waiting && !usable };
}
