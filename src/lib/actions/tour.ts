"use server";
import { createClient } from "@/lib/supabase/server";

/** Remember that this person has finished (or skipped) the welcome tour. */
export async function markTourSeen(): Promise<void> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user || data.user.user_metadata?.tour_completed_at) return;
  await supabase.auth.updateUser({ data: { tour_completed_at: new Date().toISOString() } });
}
