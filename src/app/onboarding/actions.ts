"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ACTIVE_COMPANY_COOKIE, getUser } from "@/lib/data/context";
import { fieldErrors, formToObject, onboardingSchema } from "@/lib/validation";
import { seedDemoCompany } from "@/lib/demo";
import { friendlyError } from "@/lib/utils";

export type OnboardingState = { error?: string; fieldErrors?: Record<string, string> } | undefined;

async function activate(companyId: string) {
  (await cookies()).set(ACTIVE_COMPANY_COOKIE, companyId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
}

export async function createCompany(_: OnboardingState, formData: FormData): Promise<OnboardingState> {
  const user = await getUser();
  if (!user) redirect("/login");
  const raw = formToObject(formData);
  const parsed = onboardingSchema.safeParse({ ...raw, addSelf: raw.addSelf === "on" });
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const d = parsed.data;

  const supabase = await createClient();
  const { data: companyId, error } = await supabase.rpc("create_company", {
    p_name: d.name,
    p_company_size: d.companySize,
    p_industry: d.industry ?? undefined,
    p_employee_count: d.employeeCount,
    p_timezone: d.timezone,
    p_add_self_as_employee: d.addSelf,
    p_job_title: d.jobTitle ?? undefined,
    p_weekly_hours: d.weeklyHours,
    p_is_demo: false,
  });
  if (error || !companyId) return { error: friendlyError(error, "We couldn't create your workspace. Please try again.") };
  await activate(companyId);
  // Only one follow-up destination is allowed, so this can't become an open redirect.
  redirect(formData.get("next") === "/billing" ? `/w/${companyId}/billing` : `/w/${companyId}/dashboard?welcome=1`);
}

export async function createDemoWorkspace(): Promise<OnboardingState> {
  const user = await getUser();
  if (!user) redirect("/login");
  const supabase = await createClient();

  const { data: existing } = await supabase
    .from("company_memberships")
    .select("company_id, companies!inner(is_demo)")
    .eq("user_id", user.id)
    .eq("companies.is_demo", true)
    .maybeSingle();
  if (existing) {
    await activate(existing.company_id);
    redirect(`/w/${existing.company_id}/dashboard`);
  }

  const tz = "America/New_York";
  const { data: companyId, error } = await supabase.rpc("create_company", {
    p_name: "Northwind Studio (Demo)",
    p_company_size: "11-50",
    p_industry: "Marketing agency",
    p_employee_count: 12,
    p_timezone: tz,
    p_add_self_as_employee: false,
    p_is_demo: true,
  });
  if (error || !companyId) return { error: friendlyError(error, "We couldn't create the demo workspace.") };
  try {
    await seedDemoCompany(supabase, companyId, user.id, tz);
  } catch (e) {
    console.error("demo seed failed", e);
    return { error: "The demo workspace was created but sample data failed to load. You can delete it from Settings." };
  }
  await activate(companyId);
  redirect(`/w/${companyId}/dashboard`);
}
