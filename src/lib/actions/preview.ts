"use server";
import { cookies } from "next/headers";
import { z } from "zod";
import { VIEW_AS_COOKIE, getMemberships, isManagerRole } from "@/lib/data/context";
import { createClient } from "@/lib/supabase/server";

const startSchema = z.object({
  companyId: z.uuid(),
  /** An employee id, or "generic" for an employee with no data. */
  who: z.union([z.literal("generic"), z.uuid()]),
});

/**
 * Turn on employee view for this workspace. Managers and above only, and only
 * for employees of the same workspace (checked here and again on every page load).
 * It changes what pages show, never what the person is allowed to do.
 */
export async function startEmployeeView(input: { companyId: string; who: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Choose who to view as." };
  const { companyId, who } = parsed.data;
  const membership = (await getMemberships()).find((m) => m.companyId === companyId);
  if (!membership || !isManagerRole(membership.role)) return { ok: false, error: "Only managers and administrators can use employee view." };
  if (who !== "generic") {
    const supabase = await createClient();
    const { data } = await supabase.from("employees").select("id").eq("company_id", companyId).eq("id", who).maybeSingle();
    if (!data) return { ok: false, error: "That employee isn't in this workspace." };
  }
  (await cookies()).set(VIEW_AS_COOKIE, `${companyId}:${who}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 8,
  });
  return { ok: true };
}

/** Leave employee view. */
export async function exitEmployeeView(): Promise<void> {
  (await cookies()).delete(VIEW_AS_COOKIE);
}
