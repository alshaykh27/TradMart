import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { getSupabasePublicEnv } from "./env";

/**
 * Cookie-free public client for cacheable storefront pages. Reading cookies
 * forces dynamic rendering; public catalog data needs no session, so ISR can
 * cache these pages. RLS still applies via the anon key.
 */
export function createPublicClient() {
  const { url, anonKey } = getSupabasePublicEnv();
  return createSupabaseClient<Database>(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
