import "server-only";
import { createClient } from "@/lib/supabase/server";

/**
 * Seats in use: every active employee, owners and co-owners included. The
 * database function is the same one the seat-limit trigger uses.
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
