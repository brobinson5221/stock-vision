import type { Move } from "./moves";

const percent = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

const chip = (times: number) => `⚡ ${times.toFixed(1)}× usual`;

export function moveText(move: Move | undefined): string {
  if (!move) return "";
  return `${percent.format(move.move)}%${move.unusual === null ? "" : ` ${chip(move.unusual)}`}`;
}

/** The sign carries the direction; colour only repeats it. */
export default function LastMove({ move }: { move: Move | undefined }) {
  if (!move) return "—";
  return (
    <span className="last-move">
      <span className={move.move > 0 ? "gain" : move.move < 0 ? "loss" : undefined}>{percent.format(move.move)}%</span>
      {move.unusual !== null && <span className="flag">{chip(move.unusual)}</span>}
    </span>
  );
}
