import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { env } from "@/lib/env";

/**
 * Service-role client. BYPASSES Row Level Security — use only in trusted server
 * code after performing explicit authorization checks (webhooks, cron jobs).
 * Returns null when the service key is not configured.
 */
export function createAdminClient() {
  if (!env.supabaseServiceKey || !env.supabaseUrl) return null;
  return createClient<Database>(env.supabaseUrl, env.supabaseServiceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
