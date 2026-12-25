import type { StockQuery } from "./api";

// Cut for the S&P 500, matching the starter screens' $200B and $50B.
// shortcut: bounds are inclusive, so a cap of exactly $50B or $200B shows in both neighbouring bands.
const bands = [
  { label: "Giant", rule: "$200B+", min: "200B", max: "" },
  { label: "Large", rule: "$50B–$200B", min: "50B", max: "200B" },
  { label: "Smaller", rule: "under $50B", min: "", max: "50B" },
];

/** One press sets the market cap range; pressing the same band again clears it. */
export default function SizeBands({ ranges, onChange }: {
  ranges: StockQuery["ranges"];
  onChange: (ranges: StockQuery["ranges"]) => void;
}) {
  return (
    <div className="size-bands" role="group" aria-label="Company size by market cap">
      {bands.map(({ label, rule, min, max }) => {
        const pressed = (ranges.min_market_cap ?? "") === min && (ranges.max_market_cap ?? "") === max;
        return (
          <button key={label} type="button" aria-pressed={pressed} onClick={() => onChange({
            ...ranges, min_market_cap: pressed ? "" : min, max_market_cap: pressed ? "" : max,
          })}>
            {label} ({rule})
          </button>
        );
      })}
    </div>
  );
}
