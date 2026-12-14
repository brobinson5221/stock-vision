import { defineConfig, loadEnv, type Plugin } from "vite";
import { checkPrivateEnv, contentSecurityPolicy } from "./private-site/policy.ts";

/** Adds the private build's CSP, with connect-src narrowed to the one Supabase project. */
function privatePolicy(supabaseUrl: string): Plugin {
  return {
    name: "stock-vision-private-csp",
    apply: "build",
    transformIndexHtml: (html) => html.replace(
      "<head>",
      `<head>\n    <meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy(supabaseUrl)}" />`,
    ),
  };
}

export default defineConfig(({ command, mode }) => {
  const plugins: Plugin[] = [];
  if (mode === "private") {
    const env = loadEnv(mode, process.cwd(), "VITE_");
    const { url } = checkPrivateEnv(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, {
      e2e: process.env.STOCK_VISION_E2E === "1",
    });
    if (command === "build") plugins.push(privatePolicy(url));
  }
  // Replay answers every Supabase request in the page, so it gets a URL that resolves nowhere.
  const define = mode === "replay" ? {
    "import.meta.env.VITE_SUPABASE_URL": JSON.stringify("https://replay.invalid"),
    "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": JSON.stringify("sb_publishable_replay"),
  } : undefined;
  return {
    plugins,
    define,
    server: {
      proxy: { "/api": "http://127.0.0.1:8000" },
    },
  };
});
