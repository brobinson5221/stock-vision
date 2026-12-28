import { useState, type ComponentType } from "react";
import FinishesList from "./FinishesList";
import type { ScreenerRow } from "../screener/browse";
import AgainstSectorList from "./AgainstSectorList";
import BreakoutsList from "./BreakoutsList";
import type { Baselines } from "./changes";
import ClosedGapsList from "./ClosedGapsList";
import DayAfterList from "./DayAfterList";
import type { PrivateSnapshot } from "./data";
import type { CollectorDay } from "./market";
import HourMoversList from "./HourMoversList";
import type { Moves } from "./moves";
import RecoveriesList from "./RecoveriesList";
import ReversalsList from "./ReversalsList";
import SignalsList from "./SignalsList";
import SteadyList from "./SteadyList";
import { outdated, type TodayHistory } from "./today";

/** What every list in the "Today" view is given. */
export interface TodayProps {
  rows: readonly ScreenerRow[];
  history: TodayHistory;
  snapshot: PrivateSnapshot | null;
  baselines: Baselines | null | undefined;
  days: readonly CollectorDay[];
  /** Null when the unusual-move view could not be read. */
  moves: Moves | null | undefined;
}

// A new list is one component taking TodayProps and one line here.
export const LISTS: { id: string; label: string; List: ComponentType<TodayProps> }[] = [
  { id: "recoveries", label: "Biggest recoveries", List: RecoveriesList },
  { id: "against-sector", label: "Against its sector", List: AgainstSectorList },
  { id: "reversals", label: "Morning reversals", List: ReversalsList },
  { id: "hour", label: "Past hour", List: HourMoversList },
  { id: "finishes", label: "Strong and weak finishes", List: FinishesList },
  { id: "closed-gaps", label: "Gaps closed", List: ClosedGapsList },
  { id: "steady", label: "Steady climbers", List: SteadyList },
  { id: "day-after", label: "Day after", List: DayAfterList },
  { id: "breakouts", label: "First half-hour breakouts", List: BreakoutsList },
  { id: "signals", label: "On more than one list", List: SignalsList },
];

/**
 * The last matching prices and lines stay up, with their own time, while newer lines load, so a
 * refresh never removes a focused table.
 */
export function useHeld(props: TodayProps): TodayProps {
  const [held, setHeld] = useState<TodayProps>();
  const { history, snapshot } = props;
  if (history && history.cutoff === snapshot?.cutoff && outdated(held, props)) {
    setHeld(props);
  }
  return history === null ? props : held ?? props;
}

/** Replaces the main table with one of the day's lists, picked here. */
export default function TodayPanel(props: TodayProps) {
  const [picked, setPicked] = useState(LISTS[0].id);
  const shown = useHeld(props);
  const { List } = LISTS.find(({ id }) => id === picked) ?? LISTS[0];
  return (
    <>
      <label>
        List{" "}
        <select value={picked} onChange={(event) => setPicked(event.target.value)}>
          {LISTS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      <div className="gaps"><div><List {...shown} /></div></div>
    </>
  );
}
