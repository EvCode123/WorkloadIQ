"use server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getAppContext, hasFeature, isManagerRole, PREVIEW_READ_ONLY } from "@/lib/data/context";
import { commentSchema, fieldErrors, formToObject, taskProgressSchema, taskSchema, TASK_STATUSES } from "@/lib/validation";
import { friendlyError, type ActionResult } from "@/lib/utils";
import { notifyWorkloadThresholds, emailAssignees } from "@/lib/notify";
import { loadCompanyData, distributionContext } from "@/lib/data/company-data";
import { recommendAssignees, type Recommendation } from "@/lib/workload/distribution";

export type TaskFormState = { ok?: boolean; error?: string; fieldErrors?: Record<string, string>; id?: string } | undefined;

function revalidateTaskViews(taskId?: string) {
  revalidatePath("/tasks");
  revalidatePath("/dashboard");
  revalidatePath("/my-work");
  revalidatePath("/projects", "layout");
  revalidatePath("/employees", "layout");
  if (taskId) revalidatePath(`/tasks/${taskId}`);
}

/** Create or fully edit a task (managers and above). */
export async function saveTask(_: TaskFormState, formData: FormData): Promise<TaskFormState> {
  const ctx = await getAppContext();
  if (!ctx) return { error: "Your session has expired. Please sign in again." };
  if (ctx.preview) return { error: PREVIEW_READ_ONLY };
  if (!isManagerRole(ctx.role)) return { error: "Only managers can create or edit tasks." };

  const parsed = taskSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const v = parsed.data;
  const id = formData.get("id");
  const isEdit = typeof id === "string" && id.length > 0;
  const supabase = await createClient();

  const row = {
    title: v.title,
    description: v.description,
    project_id: v.projectId,
    status: v.status,
    priority: v.priority,
    estimated_hours: v.estimatedHours,
    actual_hours: v.actualHours,
    progress: v.status === "completed" ? 100 : v.progress,
    start_date: v.startDate,
    due_date: v.dueDate,
  };

  try {
    let taskId: string;
    let previous: string[] = [];
    if (isEdit) {
      const { data, error } = await supabase.from("tasks").update(row).eq("id", id).eq("company_id", ctx.company.id).select("id").maybeSingle();
      if (error) throw error;
      if (!data) return { error: "Task not found." };
      taskId = data.id;
      const { data: cur } = await supabase.from("task_assignments").select("employee_id").eq("task_id", taskId);
      previous = (cur ?? []).map((r) => r.employee_id);
    } else {
      const { data, error } = await supabase
        .from("tasks")
        .insert({ ...row, company_id: ctx.company.id, created_by: ctx.user.id })
        .select("id")
        .single();
      if (error) throw error;
      taskId = data.id;
    }

    // Assignments: diff so existing assignees aren't re-notified.
    const next = [...new Set(v.assigneeIds)];
    const toRemove = previous.filter((e) => !next.includes(e));
    const toAdd = next.filter((e) => !previous.includes(e));
    if (toRemove.length) {
      const { error } = await supabase.from("task_assignments").delete().eq("task_id", taskId).in("employee_id", toRemove);
      if (error) throw error;
    }
    if (toAdd.length) {
      const { error } = await supabase
        .from("task_assignments")
        .insert(toAdd.map((employee_id) => ({ task_id: taskId, employee_id, company_id: ctx.company.id, assigned_by: ctx.user.id })));
      if (error) throw error;
    }

    // Required skills
    await supabase.from("task_skills").delete().eq("task_id", taskId);
    if (v.skillIds.length) {
      const { error } = await supabase.from("task_skills").insert(v.skillIds.map((skill_id) => ({ task_id: taskId, skill_id, company_id: ctx.company.id })));
      if (error) throw error;
    }

    after(async () => {
      await notifyWorkloadThresholds(ctx, [...next, ...toRemove]);
      await emailAssignees(ctx, taskId, v.title, v.dueDate, toAdd);
    });
    revalidateTaskViews(taskId);
    return { ok: true, id: taskId };
  } catch (e) {
    return { error: friendlyError(e, "Could not save the task.") };
  }
}

/** Progress update — allowed for assignees (employees) and managers. */
export async function updateTaskProgress(taskId: string, input: z.input<typeof taskProgressSchema>): Promise<ActionResult> {
  const ctx = await getAppContext();
  if (!ctx) return { ok: false, error: "Your session has expired." };
  if (ctx.preview) return { ok: false, error: PREVIEW_READ_ONLY };
  if (!z.uuid().safeParse(taskId).success) return { ok: false, error: "Invalid task." };
  const parsed = taskProgressSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const v = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tasks")
    .update({
      status: v.status,
      progress: v.status === "completed" ? 100 : v.progress,
      actual_hours: v.actualHours,
      waiting_on_employee_id: v.status === "waiting" ? v.waitingOnEmployeeId : null,
      waiting_reason: v.status === "waiting" ? v.waitingReason : null,
    })
    .eq("id", taskId)
    .eq("company_id", ctx.company.id)
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, error: friendlyError(error, "Could not update the task.") };
  if (!data) return { ok: false, error: "You can only update tasks assigned to you." };
  revalidateTaskViews(taskId);
  return { ok: true };
}

const quickUpdateSchema = z.object({
  status: z.enum(TASK_STATUSES),
  progress: z.number().int().min(0).max(100),
});

/**
 * One-click progress/status update from "My work". Only touches status and
 * progress (never actual hours or waiting details). Row Level Security limits
 * it to tasks the user is assigned to (or manages).
 */
export async function quickUpdateTask(taskId: string, input: z.input<typeof quickUpdateSchema>): Promise<ActionResult> {
  const ctx = await getAppContext();
  if (!ctx) return { ok: false, error: "Your session has expired." };
  if (ctx.preview) return { ok: false, error: PREVIEW_READ_ONLY };
  if (!z.uuid().safeParse(taskId).success) return { ok: false, error: "Invalid task." };
  const parsed = quickUpdateSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid update." };
  const { status, progress } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tasks")
    .update({
      status,
      progress: status === "completed" ? 100 : Math.min(progress, 99),
      ...(status !== "waiting" ? { waiting_on_employee_id: null, waiting_reason: null } : {}),
    })
    .eq("id", taskId)
    .eq("company_id", ctx.company.id)
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, error: friendlyError(error, "Could not update the task.") };
  if (!data) return { ok: false, error: "You can only update tasks assigned to you." };
  revalidateTaskViews(taskId);
  return { ok: true };
}

/** Quick status change (Kanban drag & drop, list menu). */
export async function setTaskStatus(taskId: string, status: string): Promise<ActionResult> {
  const ctx = await getAppContext();
  if (!ctx) return { ok: false, error: "Your session has expired." };
  if (ctx.preview) return { ok: false, error: PREVIEW_READ_ONLY };
  const s = z.enum(TASK_STATUSES).safeParse(status);
  if (!s.success || !z.uuid().safeParse(taskId).success) return { ok: false, error: "Invalid status." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tasks")
    .update({ status: s.data })
    .eq("id", taskId)
    .eq("company_id", ctx.company.id)
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, error: friendlyError(error, "Could not update the task.") };
  if (!data) return { ok: false, error: "You can only update tasks assigned to you." };
  revalidateTaskViews(taskId);
  return { ok: true };
}

export async function deleteTask(taskId: string): Promise<ActionResult> {
  const ctx = await getAppContext();
  if (!ctx || !isManagerRole(ctx.role)) return { ok: false, error: "Only managers can delete tasks." };
  if (ctx.preview) return { ok: false, error: PREVIEW_READ_ONLY };
  const supabase = await createClient();
  const { data: assigned } = await supabase.from("task_assignments").select("employee_id").eq("task_id", taskId);
  const { error } = await supabase.from("tasks").delete().eq("id", taskId).eq("company_id", ctx.company.id);
  if (error) return { ok: false, error: friendlyError(error) };
  after(() => notifyWorkloadThresholds(ctx, (assigned ?? []).map((a) => a.employee_id)));
  revalidateTaskViews();
  return { ok: true };
}

/** Move a task from one person to another (manager-approved rebalancing). */
export async function reassignTask(taskId: string, fromEmployeeId: string | null, toEmployeeId: string): Promise<ActionResult> {
  const ctx = await getAppContext();
  if (!ctx || !isManagerRole(ctx.role)) return { ok: false, error: "Only managers can reassign work." };
  if (ctx.preview) return { ok: false, error: PREVIEW_READ_ONLY };
  const ids = z.array(z.uuid()).safeParse([taskId, toEmployeeId, ...(fromEmployeeId ? [fromEmployeeId] : [])]);
  if (!ids.success) return { ok: false, error: "Invalid reassignment." };
  const supabase = await createClient();
  if (fromEmployeeId) {
    const { error } = await supabase.from("task_assignments").delete().eq("task_id", taskId).eq("employee_id", fromEmployeeId);
    if (error) return { ok: false, error: friendlyError(error) };
  }
  const { error } = await supabase
    .from("task_assignments")
    .upsert({ task_id: taskId, employee_id: toEmployeeId, company_id: ctx.company.id, assigned_by: ctx.user.id }, { onConflict: "task_id,employee_id", ignoreDuplicates: true });
  if (error) return { ok: false, error: friendlyError(error) };
  after(() => notifyWorkloadThresholds(ctx, [toEmployeeId]));
  revalidateTaskViews(taskId);
  revalidatePath("/distribution");
  return { ok: true };
}

export async function addComment(_: TaskFormState, formData: FormData): Promise<TaskFormState> {
  const ctx = await getAppContext();
  if (!ctx) return { error: "Your session has expired." };
  if (ctx.preview) return { error: PREVIEW_READ_ONLY };
  const parsed = commentSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const supabase = await createClient();
  const { error } = await supabase.from("task_comments").insert({
    company_id: ctx.company.id,
    task_id: parsed.data.taskId,
    author_id: ctx.user.id,
    body: parsed.data.body,
  });
  if (error) return { error: friendlyError(error, "Could not post your comment.") };
  revalidatePath(`/tasks/${parsed.data.taskId}`);
  return { ok: true };
}

export async function deleteComment(commentId: string, taskId: string): Promise<ActionResult> {
  const ctx = await getAppContext();
  if (!ctx) return { ok: false, error: "Your session has expired." };
  if (ctx.preview) return { ok: false, error: PREVIEW_READ_ONLY };
  const supabase = await createClient();
  const { error, count } = await supabase.from("task_comments").delete({ count: "exact" }).eq("id", commentId).eq("company_id", ctx.company.id);
  if (error || !count) return { ok: false, error: "You can only delete your own comments." };
  revalidatePath(`/tasks/${taskId}`);
  return { ok: true };
}

const suggestSchema = z.object({
  title: z.string().max(200).default(""),
  estimatedHours: z.coerce.number().min(0).max(10000),
  dueDate: z.union([z.iso.date(), z.literal(""), z.null()]).transform((v) => v || null),
  startDate: z.union([z.iso.date(), z.literal(""), z.null()]).transform((v) => v || null),
  projectId: z.union([z.uuid(), z.literal(""), z.null()]).transform((v) => v || null),
  skillIds: z.array(z.uuid()).max(20).default([]),
  priority: z.enum(["low", "medium", "high", "urgent"]).default("medium"),
  excludeEmployeeIds: z.array(z.uuid()).max(50).default([]),
});

/** Smart Distribution: ranked assignee suggestions for a task being drafted. */
export async function suggestAssignees(input: z.input<typeof suggestSchema>): Promise<ActionResult<Recommendation[]>> {
  const ctx = await getAppContext();
  if (!ctx || !isManagerRole(ctx.role)) return { ok: false, error: "Only managers can use Smart Distribution." };
  if (!hasFeature(ctx, "smart_distribution")) return { ok: false, error: "UPGRADE" };
  const parsed = suggestSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const v = parsed.data;
  const data = await loadCompanyData(ctx);
  const project = v.projectId ? data.projects.find((p) => p.id === v.projectId) : null;
  const recs = recommendAssignees(
    distributionContext(data),
    {
      title: v.title,
      estimatedHours: v.estimatedHours,
      dueDate: v.dueDate,
      startDate: v.startDate,
      departmentId: project?.departmentId ?? null,
      skillIds: v.skillIds,
      priority: v.priority,
      excludeEmployeeIds: v.excludeEmployeeIds,
    },
    5,
  );
  return { ok: true, data: recs };
}
