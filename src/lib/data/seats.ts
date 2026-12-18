import "server-only";
import { createClient } from "@/lib/supabase/server";

/**
 * Active employees that use a paid seat. Owners (the founder and any co-owners)
 * never use a seat, even when they also have an employee record. The database
 * function is the same one the seat-limit trigger uses.
 */
export async function seatsUsed(companyId: string): Promise<number> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("seats_used", { p_company: companyId });
  if (error) {
    console.error("[seats]", error.message);
    return 0;
  }
  return data ?? 0;
}
