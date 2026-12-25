import { change, line } from "./history.ts";

const percent = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

/** The change as text, for the cell and the CSV export; empty with no line. */
export function changeText(values: readonly number[]) {
  const moved = change(values);
  return moved === null ? "" : `${percent.format(moved)}%`;
}

export default function Sparkline({ label, values, days = [], width = 100 }: {
  label: string;
  values: readonly number[];
  days?: readonly number[];
  width?: number;
}) {
  const moved = change(values);
  if (moved === null) return <>—</>;
  const height = 24;
  const { points, first, end, breaks } = line(values, days, width, height);
  const tone = moved > 0 ? "gain" : moved < 0 ? "loss" : "";
  return (
    <span className={`spark ${tone}`}>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={label}>
        {breaks.map((at) => <line key={at} className="day" x1={at} x2={at} y1="0" y2={height} />)}
        <line className="first" x1="0" x2={width} y1={first} y2={first} />
        <polyline points={points} />
        <circle cx={end.x} cy={end.y} r="2" />
      </svg>
      {moved > 0 ? "▲" : moved < 0 ? "▼" : ""} {changeText(values)}
    </span>
  );
}
