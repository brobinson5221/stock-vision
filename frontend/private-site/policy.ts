// Build-time rules for the private site: only a publishable key may reach the browser,
// and the page may connect to one Supabase project and nothing else.

const PROJECT_URL = /^https:\/\/[a-z0-9]{20}\.supabase\.co$/;
/** The fake project the Playwright suite answers; allowed only when that suite builds. */
const TEST_URL = "https://test-ref.supabase.co";

export class PrivateEnvError extends Error {}

function jwtRole(key: string): string | undefined {
  const payload = key.split(".")[1];
  if (!payload) return undefined;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { role?: unknown };
    return typeof claims.role === "string" ? claims.role : undefined;
  } catch {
    return undefined;
  }
}

/** Refuses to build with a missing URL, a secret key, or a service-role JWT. */
export function checkPrivateEnv(url: string | undefined, key: string | undefined, { e2e = false } = {}): { url: string } {
  if (!url || !(PROJECT_URL.test(url) || (e2e && url === TEST_URL))) {
    throw new PrivateEnvError("VITE_SUPABASE_URL must be https://<project-ref>.supabase.co.");
  }
  if (!key) throw new PrivateEnvError("VITE_SUPABASE_PUBLISHABLE_KEY is missing.");
  if (key.startsWith("sb_publishable_")) return { url };
  if (key.startsWith("sb_secret_") || jwtRole(key) !== "anon") {
    throw new PrivateEnvError("VITE_SUPABASE_PUBLISHABLE_KEY must be the publishable (or legacy anon) key, never a secret key.");
  }
  return { url };
}

/**
 * The CSP the build writes into index.html. private-site/vercel.json sends the same policy as a
 * header with connect-src widened to *.supabase.co and frame-ancestors added; browsers apply both.
 */
export function contentSecurityPolicy(supabaseUrl: string): string {
  const directives = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    `connect-src ${supabaseUrl}`,
    "base-uri 'none'",
    "form-action 'none'",
    "manifest-src 'self'",
  ];
  return directives.join("; ");
}
