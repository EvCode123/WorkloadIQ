import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { AppContext } from "@/lib/data/context";
import { loadCompanyData } from "@/lib/data/company-data";
import { startOfWeek } from "@/lib/workload/dates";
import { env } from "@/lib/env";
import { emailLayout, escapeHtml, sendEmail } from "@/lib/email";

/**
 * After assignments change, alert employees whose workload crossed the
 * configured "high" threshold (once per person per week per level).
 * Uses the service-role client because it writes notifications for other users;
 * callers have already been authorised as managers of this company.
 */
export async function notifyWorkloadThresholds(ctx: AppContext, employeeIds: string[]) {
  const admin = createAdminClient();
  if (!admin || employeeIds.length === 0) return;
  const data = await loadCompanyData(ctx);
  const week = startOfWeek(data.today);
  const rows = [];
  for (const id of new Set(employeeIds)) {
    const e = data.analysis.employees.find((x) => x.id === id);
    const userId = data.employees.find((x) => x.id === id)?.userId;
    if (!e || !userId || (e.workload.week.status !== "high" && e.workload.week.status !== "overloaded")) continue;
    const level = e.workload.week.status;
    const { data: profile } = await admin.from("profiles").select("notification_prefs").eq("id", userId).maybeSingle();
    const prefs = (profile?.notification_prefs ?? {}) as Record<string, boolean>;
    if (prefs.workload === false) continue;
    rows.push({
      company_id: ctx.company.id,
      user_id: userId,
      type: "workload",
      title: level === "overloaded" ? `Your workload is at ${e.workload.week.workloadPct}%` : `You're approaching capacity (${e.workload.week.workloadPct}%)`,
      body: `${e.workload.week.demandHours}h of work is scheduled in the next 7 days against ${e.workload.week.capacityHours}h available. Talk to your manager if priorities need adjusting.`,
      link: `/employees/${id}`,
      dedupe_key: `workload:${id}:${week}:${level}`,
    });
  }
  if (rows.length) await admin.from("notifications").upsert(rows, { onConflict: "user_id,dedupe_key", ignoreDuplicates: true });
}

/** Email newly assigned people who opted into email notifications. */
export async function emailAssignees(ctx: AppContext, taskId: string, title: string, dueDate: string | null, employeeIds: string[]) {
  if (employeeIds.length === 0) return;
  const supabase = await createClient();
  const { data: emps } = await supabase.from("employees").select("user_id").in("id", employeeIds).not("user_id", "is", null);
  const userIds = (emps ?? []).map((e) => e.user_id!).filter((u) => u !== ctx.user.id);
  if (userIds.length === 0) return;
  const { data: profiles } = await supabase.from("profiles").select("email, notification_prefs").in("id", userIds);
  for (const p of profiles ?? []) {
    const prefs = (p.notification_prefs ?? {}) as Record<string, boolean>;
    if (!p.email || prefs.email !== true || prefs.task_assigned === false) continue;
    await sendEmail({
      to: p.email,
      subject: `New task: ${title}`,
      text: `You've been assigned "${title}" in ${ctx.company.name}.${dueDate ? ` Due ${dueDate}.` : ""}\n\n${env.appUrl}${ctx.base}/tasks/${taskId}`,
      html: emailLayout(`New task: ${title}`, `You've been assigned a task in <b>${escapeHtml(ctx.company.name)}</b>.${dueDate ? ` Due ${escapeHtml(dueDate)}.` : ""}`, {
        label: "View task",
        url: `${env.appUrl}${ctx.base}/tasks/${taskId}`,
      }),
    });
  }
}
