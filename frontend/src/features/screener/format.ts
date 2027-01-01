// The number and colour rules the screener's views share.
export const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const percent = new Intl.NumberFormat("en-US", {
  style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});
export const tone = (value: number) => (value > 0 ? "gain" : value < 0 ? "loss" : "");
