import { useState } from "react";
import {
  datesWarning, EVENTS, KINDS, LAST_DAY, monthWeeks, SAVED_ON, startMonth, stepMonth, upcoming,
} from "./economy";
import { easternDate, formatDay } from "./market";
import "./economy.css";

const monthName = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" });

/** Replaces the main table with a month of Fed decisions, inflation reports and jobs reports. */
export default function EconomyPanel({ now }: { now: number }) {
  const today = easternDate(now);
  const [picked, setPicked] = useState<string>();
  const month = picked ?? startMonth(today);
  const title = monthName.format(new Date(`${month}-01T12:00:00Z`));
  const warning = datesWarning(today);

  // Past the last saved day there is nothing current to draw, and an empty month would read as a quiet one.
  if (today > LAST_DAY) return <p role="status">{warning}</p>;

  const button = (words: string, step: number) => {
    const to = stepMonth(month, step);
    // aria-disabled, not disabled, so keyboard focus stays on the button at the last month.
    return <button type="button" aria-disabled={!to} onClick={() => to && setPicked(to)}>{words}</button>;
  };
  const next = upcoming(today);

  return (
    <section className="economy" aria-labelledby="economy-heading">
      <h3 id="economy-heading">Fed, inflation and jobs days</h3>
      <h4>Coming up</h4>
      {next.length === 0 ? <p>No more saved dates.</p> : (
        <ul>
          {next.map(({ date, kind }) => (
            <li key={`${date} ${kind}`}>
              {formatDay(date)}{date === today ? " (today)" : ""}: {KINDS[kind].name}, {KINDS[kind].time}
            </li>
          ))}
        </ul>
      )}
      <div className="economy-months">
        {button("Previous month", -1)}
        <h4 id="economy-month" aria-live="polite">{title}</h4>
        {button("Next month", 1)}
      </div>
      <table aria-labelledby="economy-month">
        <thead>
          <tr>{["Mon", "Tue", "Wed", "Thu", "Fri"].map((day) => <th key={day} scope="col">{day}</th>)}</tr>
        </thead>
        <tbody>
          {monthWeeks(month).map((week) => (
            <tr key={week.find(Boolean)}>
              {week.map((date, column) => (
                <td key={column} aria-current={date === today ? "date" : undefined}>
                  {date && <>
                    <span>{Number(date.slice(8))}{date === today ? " today" : ""}</span>
                    {EVENTS.filter((event) => event.date === date).map(({ kind }) => (
                      <strong key={kind}>{KINDS[kind].short}</strong>
                    ))}
                  </>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Fed is the day the Federal Reserve announces its interest rate decision. CPI is the monthly inflation report
        and Jobs the monthly jobs report.
      </p>
      <p>
        Dates saved {formatDay(SAVED_ON)}, through {formatDay(LAST_DAY)}, from the{" "}
        <a href="https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm" target="_blank" rel="noreferrer">
          Federal Reserve
        </a>{" "}
        and the{" "}
        <a href="https://www.bls.gov/schedule/" target="_blank" rel="noreferrer">Bureau of Labor Statistics</a>.
        They are not checked again automatically, and either can move a date.
      </p>
    </section>
  );
}
