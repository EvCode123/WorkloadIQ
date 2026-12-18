"use server";
import { createHash, randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { ACTIVE_COMPANY_COOKIE, getAppContext, hasFeature, isAdminRole, isManagerRole, PREVIEW_READ_ONLY } from "@/lib/data/context";
import {
  companySchema,
  departmentSchema,
  fieldErrors,
  formToObject,
  inviteSchema,
  notificationPrefsSchema,
  settingsSchema,
  skillSchema,
} from "@/lib/validation";
import { friendlyError, type ActionResult } from "@/lib/utils";
import { env } from "@/lib/env";
import { emailLayout, escapeHtml, sendEmail } from "@/lib/email";

export type SettingsState = { ok?: boolean; error?: string; fieldErrors?: Record<string, string>; message?: string; link?: string } | undefined;

function refresh() {
  revalidatePath("/", "layout");
}

// ---------- Company profile (owner) -----------------------------------------
export async function updateCompany(_: SettingsState, fd: FormData): Promise<SettingsState> {
  const ctx = await getAppContext();
  if (!ctx || ctx.role !== "owner") return { error: "Only the workspace owner can change company details." };
  if (ctx.preview) return { error: PREVIEW_READ_ONLY };
  const parsed = companySchema.safeParse(formToObject(fd));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const v = parsed.data;
  if (!Intl.supportedValuesOf("timeZone").includes(v.timezone) && v.timezone !== "UTC") return { fieldErrors: { timezone: "Choose a valid time zone" } };
  const supabase = await createClient();
  const { error } = await supabase
    .from("companies")
    .update({ name: v.name, company_size: v.companySize, industry: v.industry, employee_count: v.employeeCount, timezone: v.timezone })
    .eq("id", ctx.company.id);
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: "Company details saved." };
}

// ---------- Workload settings (admin) ---------------------------------------
export async function updateWorkloadSettings(_: SettingsState, fd: FormData): Promise<SettingsState> {
  const ctx = await getAppContext();
  if (!ctx || !isAdminRole(ctx.role)) return { error: "Only owners and administrators can change workload settings." };
  if (ctx.preview) return { error: PREVIEW_READ_ONLY };
  const raw = formToObject(fd);
  const custom = hasFeature(ctx, "custom_thresholds");
  if (!custom) {
    // Thresholds and working days are plan features; keep the current values.
    raw.thresholdHealthy = String(ctx.settings.threshold_healthy);
    raw.thresholdHigh = String(ctx.settings.threshold_high);
    raw.thresholdOverloaded = String(ctx.settings.threshold_overloaded);
    raw.workingDays = ctx.settings.working_days.map(String);
  }
  const parsed = settingsSchema.safeParse(raw);
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase
    .from("company_settings")
    .update({
      threshold_healthy: v.thresholdHealthy,
      threshold_high: v.thresholdHigh,
      threshold_overloaded: v.thresholdOverloaded,
      working_days: [...new Set(v.workingDays)].sort(),
      default_weekly_hours: v.defaultWeeklyHours,
      deadline_warning_days: v.deadlineWarningDays,
      max_concurrent_tasks: v.maxConcurrentTasks,
      no_deadline_horizon_days: v.noDeadlineHorizonDays,
    })
    .eq("company_id", ctx.company.id);
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: "Workload settings saved. All workload figures now use the new values." };
}

// ---------- Departments (admin) & skills (managers) --------------------------
export async function saveDepartment(_: SettingsState, fd: FormData): Promise<SettingsState> {
  const ctx = await getAppContext();
  if (!ctx || !isAdminRole(ctx.role)) return { error: "Only owners and administrators can manage departments." };
  if (ctx.preview) return { error: PREVIEW_READ_ONLY };
  const parsed = departmentSchema.safeParse(formToObject(fd));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const id = fd.get("id");
  const supabase = await createClient();
  const res =
    typeof id === "string" && id
      ? await supabase.from("departments").update(parsed.data).eq("id", id).eq("company_id", ctx.company.id)
      : await supabase.from("departments").insert({ ...parsed.data, company_id: ctx.company.id });
  if (res.error) return { error: friendlyError(res.error) };
  refresh();
  return { ok: true };
}

export async function deleteDepartment(id: string): Promise<ActionResult> {
  const ctx = await getAppContext();
  if (!ctx || !isAdminRole(ctx.role)) return { ok: false, error: "Only owners and administrators can manage departments." };
  if (ctx.preview) return { ok: false, error: PREVIEW_READ_ONLY };
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Invalid department." };
  const supabase = await createClient();
  const { error } = await supabase.from("departments").delete().eq("id", id).eq("company_id", ctx.company.id);
  if (error) return { ok: false, error: friendlyError(error) };
  refresh();
  return { ok: true };
}

export async function addSkill(_: SettingsState, fd: FormData): Promise<SettingsState> {
  const ctx = await getAppContext();
  if (!ctx || !isManagerRole(ctx.role)) return { error: "Only managers can manage skills." };
  if (ctx.preview) return { error: PREVIEW_READ_ONLY };
  const parsed = skillSchema.safeParse(formToObject(fd));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const supabase = await createClient();
  const { error } = await supabase.from("skills").insert({ name: parsed.data.name, company_id: ctx.company.id });
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true };
}

export async function deleteSkill(id: string): Promise<ActionResult> {
  const ctx = await getAppContext();
  if (!ctx || !isManagerRole(ctx.role)) return { ok: false, error: "Only managers can manage skills." };
  if (ctx.preview) return { ok: false, error: PREVIEW_READ_ONLY };
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Invalid skill." };
  const supabase = await createClient();
  const { error } = await supabase.from("skills").delete().eq("id", id).eq("company_id", ctx.company.id);
  if (error) return { ok: false, error: friendlyError(error) };
  refresh();
  return { ok: true };
}

// ---------- Members & invitations (admin) ----------------------------------
export async function inviteMember(_: SettingsState, fd: FormData): Promise<SettingsState> {
  const ctx = await getAppContext();
  if (!ctx || !isAdminRole(ctx.role)) return { error: "Only owners and administrators can invite people." };
  if (ctx.preview) return { error: PREVIEW_READ_ONLY };
  if (ctx.company.is_demo) return { error: "Invitations are disabled in demo workspaces. Create your real workspace to invite your team." };
  const parsed = inviteSchema.safeParse(formToObject(fd));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const v = parsed.data;
  if (v.role === "admin" && ctx.role !== "owner") return { error: "Only an owner can invite administrators." };
  if (v.role === "owner" && ctx.role !== "owner") return { error: "Only an owner can invite co-owners." };

  const supabase = await createClient();
  const { data: existing } = await supabase
    .from("invitations")
    .select("id")
    .eq("company_id", ctx.company.id)
    .ilike("email", v.email)
    .is("accepted_at", null)
    .gt("expires_at", new Date().toISOString());
  if (existing && existing.length > 0) {
    // Replace a pending invitation rather than stacking several valid links.
    await supabase.from("invitations").delete().in("id", existing.map((e) => e.id));
  }

  // The raw token only ever exists in the link; the database stores its SHA-256 hash.
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token, "utf8").digest("hex");
  const { error } = await supabase.from("invitations").insert({
    company_id: ctx.company.id,
    email: v.email.toLowerCase(),
    role: v.role,
    employee_id: v.employeeId,
    token_hash: tokenHash,
    invited_by: ctx.user.id,
  });
  if (error) return { error: friendlyError(error, "Could not create the invitation.") };

  const link = `${env.appUrl}/invite/${token}`;
  const inviter = ctx.profile?.full_name || ctx.user.email;
  const asWhat = v.role === "owner" ? " as a co-owner" : "";
  const sent = await sendEmail({
    to: v.email,
    subject: `${inviter} invited you to ${ctx.company.name}${asWhat} on WorkloadIQ`,
    text: `${inviter} invited you to join ${ctx.company.name}${asWhat} on WorkloadIQ.\n\nAccept: ${link}\n\nThis link expires in 7 days.`,
    html: emailLayout(
      `Join ${escapeHtml(ctx.company.name)} on WorkloadIQ`,
      `${escapeHtml(inviter)} invited you to join <b>${escapeHtml(ctx.company.name)}</b>${asWhat}. This link expires in 7 days.`,
      { label: "Accept invitation", url: link },
    ),
  });
  revalidatePath("/settings/members");
  return {
    ok: true,
    link,
    message: sent ? `Invitation emailed to ${v.email}. You can also share the link below.` : `Email isn't configured, so share this link with ${v.email} directly. It works once and expires in 7 days.`,
  };
}

export async function revokeInvitation(id: string): Promise<ActionResult> {
  const ctx = await getAppContext();
  if (!ctx || !isAdminRole(ctx.role)) return { ok: false, error: "Only owners and administrators can manage invitations." };
  if (ctx.preview) return { ok: false, error: PREVIEW_READ_ONLY };
  const supabase = await createClient();
  const { error } = await supabase.from("invitations").delete().eq("id", id).eq("company_id", ctx.company.id);
  if (error) return { ok: false, error: friendlyError(error) };
  revalidatePath("/settings/members");
  return { ok: true };
}

export async function changeMemberRole(membershipId: string, role: string): Promise<ActionResult> {
  const ctx = await getAppContext();
  if (!ctx || !isAdminRole(ctx.role)) return { ok: false, error: "Only owners and administrators can change roles." };
  if (ctx.preview) return { ok: false, error: PREVIEW_READ_ONLY };
  const r = z.enum(["owner", "admin", "manager", "employee"]).safeParse(role);
  if (!r.success || !z.uuid().safeParse(membershipId).success) return { ok: false, error: "Invalid role." };
  if (r.data === "admin" && ctx.role !== "owner") return { ok: false, error: "Only an owner can grant administrator access." };
  if (r.data === "owner" && ctx.role !== "owner") return { ok: false, error: "Only an owner can make someone a co-owner." };
  const supabase = await createClient();
  // The database also guards this (owner protection, no self-promotion).
  const { data, error } = await supabase
    .from("company_memberships")
    .update({ role: r.data })
    .eq("id", membershipId)
    .eq("company_id", ctx.company.id)
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, error: friendlyError(error) };
  if (!data) return { ok: false, error: "Member not found." };
  revalidatePath("/settings/members");
  return { ok: true };
}

export async function removeMember(membershipId: string): Promise<ActionResult> {
  const ctx = await getAppContext();
  if (!ctx || !isAdminRole(ctx.role)) return { ok: false, error: "Only owners and administrators can remove members." };
  if (ctx.preview) return { ok: false, error: PREVIEW_READ_ONLY };
  const supabase = await createClient();
  const { data: m } = await supabase.from("company_memberships").select("user_id").eq("id", membershipId).eq("company_id", ctx.company.id).maybeSingle();
  if (!m) return { ok: false, error: "Member not found." };
  if (m.user_id === ctx.user.id) return { ok: false, error: "You can't remove yourself here." };
  const { error, count } = await supabase.from("company_memberships").delete({ count: "exact" }).eq("id", membershipId).eq("company_id", ctx.company.id);
  if (error) return { ok: false, error: friendlyError(error) };
  if (!count) return { ok: false, error: "This member can't be removed." };
  // Their employee record stays (work history), but is unlinked from the login.
  await supabase.from("manager_scopes").delete().eq("company_id", ctx.company.id).eq("user_id", m.user_id);
  revalidatePath("/settings/members");
  return { ok: true };
}

export async function setManagerScopes(userId: string, departmentIds: string[]): Promise<ActionResult> {
  const ctx = await getAppContext();
  if (!ctx || !isAdminRole(ctx.role)) return { ok: false, error: "Only owners and administrators can change manager scopes." };
  if (ctx.preview) return { ok: false, error: PREVIEW_READ_ONLY };
  if (!hasFeature(ctx, "manager_scopes")) return { ok: false, error: "Department-scoped managers are available on the Business plan." };
  const ids = z.array(z.uuid()).max(100).safeParse(departmentIds);
  if (!ids.success || !z.uuid().safeParse(userId).success) return { ok: false, error: "Invalid selection." };
  const supabase = await createClient();
  const { error: delErr } = await supabase.from("manager_scopes").delete().eq("company_id", ctx.company.id).eq("user_id", userId);
  if (delErr) return { ok: false, error: friendlyError(delErr) };
  if (ids.data.length) {
    const { error } = await supabase
      .from("manager_scopes")
      .insert(ids.data.map((department_id) => ({ company_id: ctx.company.id, user_id: userId, department_id })));
    if (error) return { ok: false, error: friendlyError(error) };
  }
  revalidatePath("/settings/members");
  return { ok: true };
}

export async function leaveWorkspace(): Promise<ActionResult> {
  const ctx = await getAppContext();
  if (!ctx) return { ok: false, error: "Your session has expired." };
  if (ctx.preview) return { ok: false, error: PREVIEW_READ_ONLY };
  if (ctx.role === "owner" && ctx.company.created_by === ctx.user.id) {
    return { ok: false, error: "As the founder you can't leave your own workspace. Delete it instead." };
  }
  const supabase = await createClient();
  const { error } = await supabase.from("company_memberships").delete().eq("company_id", ctx.company.id).eq("user_id", ctx.user.id);
  if (error) return { ok: false, error: friendlyError(error) };
  (await cookies()).delete(ACTIVE_COMPANY_COOKIE);
  refresh();
  return { ok: true };
}

export async function deleteWorkspace(confirmName: string): Promise<ActionResult> {
  const ctx = await getAppContext();
  if (!ctx || ctx.role !== "owner") return { ok: false, error: "Only the owner can delete this workspace." };
  if (!(await isFounder(ctx))) return { ok: false, error: "Only the person who created this workspace can delete it." };
  if (ctx.preview) return { ok: false, error: PREVIEW_READ_ONLY };
  if (confirmName.trim() !== ctx.company.name) return { ok: false, error: "Type the workspace name exactly to confirm." };
  if (ctx.subscription.stripe_subscription_id && ["active", "trialing", "past_due"].includes(ctx.subscription.status) && !ctx.subscription.cancel_at_period_end) {
    return { ok: false, error: "Cancel the paid subscription in Billing before deleting this workspace." };
  }
  const supabase = await createClient();
  const { error, count } = await supabase.from("companies").delete({ count: "exact" }).eq("id", ctx.company.id);
  if (error || !count) return { ok: false, error: friendlyError(error, "Could not delete the workspace.") };
  (await cookies()).delete(ACTIVE_COMPANY_COOKIE);
  refresh();
  return { ok: true };
}

/** The founder created the workspace. If their account is gone, every owner counts as founder. */
async function isFounder(ctx: NonNullable<Awaited<ReturnType<typeof getAppContext>>>) {
  const founder = ctx.company.created_by;
  if (!founder || founder === ctx.user.id) return true;
  const supabase = await createClient();
  const { data } = await supabase.from("company_memberships").select("id").eq("company_id", ctx.company.id).eq("user_id", founder).maybeSingle();
  return !data;
}

// ---------- Personal profile & notifications --------------------------------
export async function updateProfile(_: SettingsState, fd: FormData): Promise<SettingsState> {
  const ctx = await getAppContext();
  if (!ctx) return { error: "Your session has expired." };
  if (ctx.preview) return { error: PREVIEW_READ_ONLY };
  const parsed = z.object({ fullName: z.string().trim().min(1, "Enter your name").max(120) }).safeParse(formToObject(fd));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const supabase = await createClient();
  const { error } = await supabase.from("profiles").update({ full_name: parsed.data.fullName }).eq("id", ctx.user.id);
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true, message: "Profile saved." };
}

export async function updateNotificationPrefs(prefs: Record<string, boolean>): Promise<ActionResult> {
  const ctx = await getAppContext();
  if (!ctx) return { ok: false, error: "Your session has expired." };
  if (ctx.preview) return { ok: false, error: PREVIEW_READ_ONLY };
  const parsed = notificationPrefsSchema.safeParse(prefs);
  if (!parsed.success) return { ok: false, error: "Invalid preferences." };
  const supabase = await createClient();
  const { error } = await supabase.from("profiles").update({ notification_prefs: parsed.data }).eq("id", ctx.user.id);
  if (error) return { ok: false, error: friendlyError(error) };
  revalidatePath("/settings/profile");
  return { ok: true };
}

// ---------- Notifications ---------------------------------------------------
export async function markNotificationsRead(ids: string[] | "all"): Promise<ActionResult> {
  const ctx = await getAppContext();
  if (!ctx) return { ok: false, error: "Your session has expired." };
  if (ctx.preview) return { ok: false, error: PREVIEW_READ_ONLY };
  const supabase = await createClient();
  let q = supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", ctx.user.id).is("read_at", null);
  if (ids !== "all") {
    const parsed = z.array(z.uuid()).max(500).safeParse(ids);
    if (!parsed.success) return { ok: false, error: "Invalid selection." };
    q = q.in("id", parsed.data);
  } else {
    q = q.eq("company_id", ctx.company.id);
  }
  const { error } = await q;
  if (error) return { ok: false, error: friendlyError(error) };
  revalidatePath("/", "layout");
  return { ok: true };
}
