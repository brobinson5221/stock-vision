// The only Supabase client. It holds the publishable key; RLS limits reads to the owner at aal2.
// Sessions live in sessionStorage, so closing the tab signs out.
import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;

export const supabase = createClient(url, key, {
  auth: { persistSession: true, storage: sessionStorage, autoRefreshToken: true, detectSessionInUrl: false },
});
