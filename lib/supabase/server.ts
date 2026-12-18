import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./config";

/** Server-side client using the public anon key (RLS still applies). For RSC data fetching. */
export function createServerReadClient() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error("Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.");
  }
  return createSupabaseClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    // autoRefreshToken must be off: on the server it starts a timer per client that is never stopped, and since a client is
    // created on every request, each one stayed in memory for good (the host kept running out of memory and restarting).
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
