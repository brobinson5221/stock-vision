// The only Supabase client. It holds the publishable key; RLS limits reads to the owner at aal2.
// Sessions live in sessionStorage, so closing the tab signs out, unless the owner asks to be
// remembered: then the signed-in (aal2) session moves to localStorage for REMEMBER_DAYS.
import { createClient } from "@supabase/supabase-js";
import { clearCompanyCache } from "./companyCache";

const url = import.meta.env.VITE_SUPABASE_URL as string;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;

const SESSION = "stock-vision:auth";
const UNTIL = "stock-vision:remember-until";
export const REMEMBER_DAYS = 7;

/** Writes a session back where it already is; a new one always starts in this tab only. */
const storage = {
  getItem: (name: string) => sessionStorage.getItem(name) ?? localStorage.getItem(name),
  setItem(name: string, value: string) {
    const remembered = sessionStorage.getItem(name) === null && localStorage.getItem(name) !== null;
    (remembered ? localStorage : sessionStorage).setItem(name, value);
  },
  removeItem(name: string) {
    sessionStorage.removeItem(name);
    localStorage.removeItem(name);
  },
};

export const supabase = createClient(url, key, {
  auth: { persistSession: true, storageKey: SESSION, storage, autoRefreshToken: true, detectSessionInUrl: false },
});

/** Keeps this tab's signed-in session on this device. Call only after the code is verified. */
export function remember() {
  const session = sessionStorage.getItem(SESSION);
  if (session === null) return;
  localStorage.setItem(UNTIL, String(Date.now() + REMEMBER_DAYS * 86_400_000));
  localStorage.setItem(SESSION, session);
  sessionStorage.removeItem(SESSION);
}

export function forget() {
  storage.removeItem(SESSION);
  localStorage.removeItem(UNTIL);
}

/**
 * Signs this device out once the remembered days are over, and says whether it did.
 * shortcut: only this page enforces the limit; server-side time-boxed sessions need Supabase Pro.
 */
export async function expireRemembered(): Promise<boolean> {
  if (localStorage.getItem(SESSION) === null || Number(localStorage.getItem(UNTIL)) > Date.now()) return false;
  clearCompanyCache();
  try {
    await supabase.auth.signOut({ scope: "local" });
  } finally {
    forget();
  }
  return true;
}
