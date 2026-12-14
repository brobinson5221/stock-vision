import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkPrivateEnv, contentSecurityPolicy, PrivateEnvError } from "../../private-site/policy.ts";

const URL_OK = "https://abcdefghijklmnopqrst.supabase.co";
const jwt = (role: string) => `e30.${Buffer.from(JSON.stringify({ role })).toString("base64url")}.c2ln`;

test("accepts only a publishable or legacy anon key", () => {
  assert.deepEqual(checkPrivateEnv(URL_OK, "sb_publishable_abc"), { url: URL_OK });
  assert.deepEqual(checkPrivateEnv(URL_OK, jwt("anon")), { url: URL_OK });
  for (const key of ["sb_secret_abc", jwt("service_role"), "not-a-key", undefined]) {
    assert.throws(() => checkPrivateEnv(URL_OK, key), PrivateEnvError);
  }
});

test("allows the fake test project only for the browser suite", () => {
  assert.throws(() => checkPrivateEnv("https://test-ref.supabase.co", "sb_publishable_abc"), PrivateEnvError);
  assert.deepEqual(checkPrivateEnv("https://test-ref.supabase.co", "sb_publishable_abc", { e2e: true }),
    { url: "https://test-ref.supabase.co" });
});

test("refuses a URL that is not a Supabase project", () => {
  for (const url of [undefined, "http://abcdefghijklmnopqrst.supabase.co", "https://evil.example", `${URL_OK}/`]) {
    assert.throws(() => checkPrivateEnv(url, "sb_publishable_abc"), PrivateEnvError);
  }
});

test("both Vercel sites build only from main, so branch pushes don't use up the limit", () => {
  for (const path of ["../../private-site/vercel.json", "../../vercel.json"]) {
    const config = JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8")) as {
      git?: { deploymentEnabled?: unknown };
    };
    assert.deepEqual(config.git?.deploymentEnabled, { "**": false, main: true }, path);
  }
});

test("the Vercel header policy matches the meta policy except where it must differ", () => {
  const config = JSON.parse(readFileSync(new URL("../../private-site/vercel.json", import.meta.url), "utf8")) as {
    headers: { source: string; headers: { key: string; value: string }[] }[];
    rewrites?: unknown;
  };
  assert.equal(config.rewrites, undefined, "the private site must not relay anything through /api");
  const header = config.headers[0].headers.find(({ key }) => key === "Content-Security-Policy")?.value;
  const expected = contentSecurityPolicy("https://*.supabase.co") + "; frame-ancestors 'none'";
  assert.equal(header, expected);
});
