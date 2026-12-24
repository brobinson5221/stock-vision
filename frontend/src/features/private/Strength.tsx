const points = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

export const strengthText = (value: number | undefined) => value === undefined ? "" : `${points.format(value)} pts`;

/** The sign carries the direction; colour only repeats it. */
export default function Strength({ value }: { value: number | undefined }) {
  if (value === undefined) return "—";
  // Coloured by the shown figure, so a rounded zero has no colour.
  const shown = Math.round(value * 100);
  return <span className={shown > 0 ? "gain" : shown < 0 ? "loss" : undefined}>{strengthText(value)}</span>;
}
