// Fails when the public build contains Supabase code or a Supabase address.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = process.argv[2] ?? "dist";
const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(js|html|css|map)$/.test(name)) files.push(path);
  }
};
walk(root);
const leaks = files.filter((path) => /supabase/i.test(readFileSync(path, "utf8")));
if (files.length === 0 || leaks.length > 0) {
  console.error(files.length === 0 ? `No build output in ${root}.` : `Supabase code in the public build: ${leaks.join(", ")}`);
  process.exit(1);
}
console.log(`Public build has no Supabase code (${files.length} files checked).`);
