const signed = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

/** An arrow and a sign, so a gain or loss never shows by colour alone. */
export function Moved({ percent }: { percent: number }) {
  return (
    <span className={percent > 0 ? "gain" : percent < 0 ? "loss" : ""}>
      {percent > 0 ? "▲" : percent < 0 ? "▼" : ""} {signed.format(percent)}%
    </span>
  );
}
