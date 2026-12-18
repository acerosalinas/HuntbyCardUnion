import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "./config";

/**
 * Service-role client. Bypasses Row Level Security — only ever import this
 * from Server Actions / Route Handlers, never from client components.
 */
export function createAdminClient() {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!SUPABASE_URL || !serviceRoleKey) {
    throw new Error("Supabase admin client requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  }
  return createSupabaseClient(SUPABASE_URL, serviceRoleKey, {
    // autoRefreshToken must be off: on the server it starts a timer per client that is never stopped, and since a client is
    // created on every request, each one stayed in memory for good (the host kept running out of memory and restarting).
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
