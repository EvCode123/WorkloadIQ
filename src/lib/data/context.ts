import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/database.types";
import { getPlan, planHasFeature, promoEnded, type Feature, type Plan } from "@/lib/plans";
import { DEFAULT_SETTINGS, type EngineSettings } from "@/lib/workload/engine";
import { WORKSPACE_HEADER, WORKSPACE_PATH_HEADER, isWorkspacePath, parseWorkspacePath, workspaceBase } from "@/lib/workspace-path";

export const ACTIVE_COMPANY_COOKIE = "wiq_company";
/** "<companyId>:<employeeId>" or "<companyId>:generic" while a manager previews the employee view. */
export const VIEW_AS_COOKIE = "wiq_view_as";
export const PREVIEW_READ_ONLY = "You're in employee view, which is read-only. Exit employee view to make changes.";

/** Set while a manager is looking at the app the way an employee would. */
export interface EmployeePreview {
  /** The employee being previewed; null for a generic employee with no data. */
  employeeId: string | null;
  name: string | null;
  /** The previewed employee's login, if they have one (tasks they created stay visible to them). */
  userId: string | null;
  /** The signed-in person's real role. */
  realRole: Role;
}

export type Role = Database["public"]["Enums"]["member_role"];
type Tables = Database["public"]["Tables"];
export type CompanyRow = Tables["companies"]["Row"];
export type SettingsRow = Tables["company_settings"]["Row"];
export type SubscriptionRow = Tables["subscriptions"]["Row"];
export type ProfileRow = Tables["profiles"]["Row"];

export interface Membership {
  companyId: string;
  companyName: string;
  role: Role;
  isDemo: boolean;
}

export interface AppContext {
  user: { id: string; email: string };
  profile: ProfileRow | null;
  memberships: Membership[];
  company: CompanyRow;
  role: Role;
  settings: SettingsRow;
  engineSettings: EngineSettings;
  subscription: SubscriptionRow;
  plan: Plan;
  /** The signed-in user's own employee record in this company, if any. */
  employeeId: string | null;
  /** URL prefix for this workspace, e.g. "/w/<companyId>". Prepend to app paths. */
  base: string;
  /** True when the URL named this workspace (false: fell back to the default). */
  fromUrl: boolean;
  /**
   * Employee view (managers and above only). While set, pages render with the
   * employee role and the previewed employee's data only. Server actions always
   * get the person's real role, and refuse to change anything while this is set.
   */
  preview: EmployeePreview | null;
}

export const isAdminRole = (r: Role) => r === "owner" || r === "admin";
export const isManagerRole = (r: Role) => r === "owner" || r === "admin" || r === "manager";

/** The verified signed-in user (validated with the Supabase Auth server). */
export const getUser = cache(async () => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return data.user;
});

export const getMemberships = cache(async (): Promise<Membership[]> => {
  const user = await getUser();
  if (!user) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("company_memberships")
    .select("company_id, role, companies(name, is_demo)")
    .eq("user_id", user.id)
    .order("created_at", { ascending: true });
  return (data ?? [])
    .filter((m) => m.companies)
    .map((m) => ({
      companyId: m.company_id,
      role: m.role,
      companyName: m.companies!.name,
      isDemo: m.companies!.is_demo,
    }));
});

/**
 * Turns an app path such as "/dashboard" into its full workspace address
 * ("/w/<id>/dashboard") for a user who has just signed in. Server actions
 * should redirect straight to the final address: a redirect that triggers
 * further redirects inside an action response can leave the page blank.
 * Employees' "/dashboard" is their own task list, "/my-work".
 */
export async function resolveAppPath(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  path: string,
): Promise<string> {
  const [pathname] = path.split(/[?#]/);
  if (parseWorkspacePath(pathname) || !isWorkspacePath(pathname)) return path;
  const { data } = await supabase
    .from("company_memberships")
    .select("company_id, role, companies(is_demo)")
    .eq("user_id", userId)
    .order("created_at", { ascending: true });
  const ms = (data ?? []).filter((m) => m.companies);
  // No workspace yet: create one first. Billing is remembered so promo/paid sign-ups land there next.
  if (ms.length === 0) return pathname === "/billing" ? "/onboarding?next=/billing" : "/onboarding";
  const preferred = (await cookies()).get(ACTIVE_COMPANY_COOKIE)?.value;
  const m = ms.find((x) => x.company_id === preferred) ?? ms.find((x) => !x.companies!.is_demo) ?? ms[0];
  const target = m.role === "employee" && pathname === "/dashboard" ? "/my-work" + path.slice(pathname.length) : path;
  return workspaceBase(m.company_id) + target;
}

/**
 * Loads everything a page needs about who is signed in and which workspace is
 * active. Returns null when signed out or when the user has no workspace yet.
 */
export const getAppContext = cache(async (): Promise<AppContext | null> => {
  const user = await getUser();
  if (!user) return null;
  const memberships = await getMemberships();
  if (memberships.length === 0) return null;

  // The tab's URL decides the workspace; the cookie is only the default for new tabs.
  const requested = (await headers()).get(WORKSPACE_HEADER);
  const fromUrl = memberships.find((m) => m.companyId === requested);
  const preferred = (await cookies()).get(ACTIVE_COMPANY_COOKIE)?.value;
  const active = fromUrl ?? memberships.find((m) => m.companyId === preferred) ?? memberships.find((m) => !m.isDemo) ?? memberships[0];

  const supabase = await createClient();
  const [companyRes, settingsRes, subRes, profileRes, empRes] = await Promise.all([
    supabase.from("companies").select("*").eq("id", active.companyId).single(),
    supabase.from("company_settings").select("*").eq("company_id", active.companyId).single(),
    supabase.from("subscriptions").select("*").eq("company_id", active.companyId).single(),
    supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
    supabase.from("employees").select("id").eq("company_id", active.companyId).eq("user_id", user.id).maybeSingle(),
  ]);
  if (!companyRes.data || !settingsRes.data) return null;

  const settings = settingsRes.data;
  const stored: SubscriptionRow = subRes.data ?? {
    company_id: active.companyId,
    plan: "free",
    status: "active",
    seat_limit: 3,
    project_limit: 2,
    stripe_customer_id: null,
    stripe_subscription_id: null,
    stripe_price_id: null,
    current_period_end: null,
    cancel_at_period_end: false,
    updated_at: new Date().toISOString(),
  };
  // An ended promo is the Free plan, even before the daily job rewrites the row.
  const subscription: SubscriptionRow = promoEnded(stored.status, stored.current_period_end)
    ? { ...stored, plan: "free", status: "active", seat_limit: 3, project_limit: 2, current_period_end: null }
    : stored;
  const effectivePlan = planHasFeature(subscription.plan, subscription.status, "projects") ? getPlan(subscription.plan) : getPlan("free");

  const ownEmployeeId = empRes.data?.id ?? null;
  const preview = await readPreview(active, supabase);
  // Server actions keep the real role and identity, so a preview can never act as someone else.
  const isAction = Boolean((await headers()).get("next-action"));
  const asEmployee = preview && !isAction;

  return {
    user: { id: user.id, email: user.email ?? "" },
    profile: profileRes.data,
    memberships,
    company: companyRes.data,
    role: asEmployee ? "employee" : active.role,
    settings,
    engineSettings: engineSettingsFrom(settings),
    subscription,
    plan: effectivePlan,
    employeeId: asEmployee ? preview.employeeId : ownEmployeeId,
    base: workspaceBase(active.companyId),
    fromUrl: Boolean(fromUrl),
    preview,
  };
});

/** Reads the employee-view cookie; only managers and above can preview, and only employees of this workspace. */
async function readPreview(
  active: Membership,
  supabase: Awaited<ReturnType<typeof createClient>>,
): Promise<EmployeePreview | null> {
  if (!isManagerRole(active.role)) return null;
  const raw = (await cookies()).get(VIEW_AS_COOKIE)?.value;
  if (!raw) return null;
  const [companyId, who] = raw.split(":");
  if (companyId !== active.companyId || !who) return null;
  if (who === "generic") return { employeeId: null, name: null, userId: null, realRole: active.role };
  if (!/^[0-9a-f-]{36}$/i.test(who)) return null;
  const { data } = await supabase
    .from("employees")
    .select("id, full_name, user_id")
    .eq("company_id", active.companyId)
    .eq("id", who)
    .maybeSingle();
  if (!data) return null;
  return { employeeId: data.id, name: data.full_name, userId: data.user_id, realRole: active.role };
}

/** For pages: redirect to login/onboarding when there's no usable context. */
export async function requireContext(): Promise<AppContext> {
  const user = await getUser();
  if (!user) redirect("/login");
  const ctx = await getAppContext();
  if (!ctx) redirect("/onboarding");
  return ctx;
}

/** For pages restricted to managers and above. */
export async function requireManager(): Promise<AppContext> {
  const ctx = await requireContext();
  if (!isManagerRole(ctx.role)) redirect(`${ctx.base}/my-work`);
  return ctx;
}

export async function requireAdmin(): Promise<AppContext> {
  const ctx = await requireContext();
  if (!isAdminRole(ctx.role)) redirect(isManagerRole(ctx.role) ? `${ctx.base}/dashboard?denied=1` : `${ctx.base}/my-work`);
  return ctx;
}

export function hasFeature(ctx: AppContext, feature: Feature): boolean {
  return planHasFeature(ctx.subscription.plan, ctx.subscription.status, feature);
}

export function engineSettingsFrom(settings: SettingsRow): EngineSettings {
  return {
    ...DEFAULT_SETTINGS,
    thresholdHealthy: settings.threshold_healthy,
    thresholdHigh: settings.threshold_high,
    thresholdOverloaded: settings.threshold_overloaded,
    workingDays: settings.working_days,
    noDeadlineHorizonDays: settings.no_deadline_horizon_days,
    maxConcurrentTasks: settings.max_concurrent_tasks,
  };
}

/** Where this request wanted to go inside the app (set by the proxy), e.g. "/tasks?view=board". */
export async function requestedAppPath(): Promise<string> {
  return (await headers()).get(WORKSPACE_PATH_HEADER) || "/dashboard";
}
