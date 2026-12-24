// Fails when the public build contains Supabase code, an auth flow, or any private-only text.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** Text that may appear only in the private build. Each entry is case-insensitive. */
export const PRIVATE_ONLY = [
  "supabase",
  "latest_private_snapshot",
  "private_reference",
  "private_collector_days",
  "private-snapshot",
  "Public.com 1-minute bars",
  "refresh-aal",
  "aal2",
  "totp",
  "Sign out",
  "Keep me signed in",
  "stock-vision:remember",
  "stock-vision-private",
  "private-source",
  "sign-in-heading",
  "mfa_challenge",
  "universe_invalid",
  "start_window_missed",
  "VITE_SUPABASE",
  "publishable",
  "private_prices",
  "replay.invalid",
  "Data is stale",
  "private_fundamentals",
  "Finnhub",
  "private_price_history",
  "Price lines",
  "private_change_baselines",
  "not the official open",
  "Gap up",
  "gap filled",
  "S&P 500 sectors",
  "Gap down",
  "first sweep is missing",
  "so there is no last close",
  "usable prices to compare",
  "opened 2% or more",
];

export function listBuildFiles(root) {
  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(js|html|css|map)$/.test(name)) files.push(path);
    }
  };
  walk(root);
  return files;
}

/** Returns "path: term" for every private-only term found in the build's files. */
export function findLeaks(root) {
  const leaks = [];
  for (const path of listBuildFiles(root)) {
    const text = readFileSync(path, "utf8").toLowerCase();
    for (const term of PRIVATE_ONLY) if (text.includes(term.toLowerCase())) leaks.push(`${path}: ${term}`);
  }
  return leaks;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = process.argv[2] ?? "dist";
  const count = listBuildFiles(root).length;
  const leaks = findLeaks(root);
  if (count === 0 || leaks.length > 0) {
    console.error(count === 0 ? `No build output in ${root}.` : `Private-only code or text in the public build:\n${leaks.join("\n")}`);
    process.exit(1);
  }
  console.log(`Public build has no private-only code or text (${count} files checked).`);
}
