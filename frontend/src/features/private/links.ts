// Free sites about one stock. Only public names go into an address, and nothing is sent until a link is pressed.
export interface StockLink { label: string; url: string }

export function stockLinks(symbol: string, name: string): StockLink[] {
  // Class shares: BRK.B here, BRK-B on Yahoo and Finviz, brk.b on StockAnalysis.
  const dashed = encodeURIComponent(symbol.replace(".", "-"));
  const dotted = encodeURIComponent(symbol.toLowerCase());
  const search = new URLSearchParams({ q: `${name} ${symbol} investor relations` });
  return [
    // No investor page address is stored, so this is a search and says so.
    { label: "Investor pages (search)", url: `https://duckduckgo.com/?${search}` },
    { label: "Yahoo Finance", url: `https://finance.yahoo.com/quote/${dashed}/` },
    { label: "StockAnalysis", url: `https://stockanalysis.com/stocks/${dotted}/` },
    { label: "Finviz", url: `https://finviz.com/quote.ashx?t=${dashed}` },
  ];
}
