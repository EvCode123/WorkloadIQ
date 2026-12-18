"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getAppContext, isAdminRole, isManagerRole, PREVIEW_READ_ONLY } from "@/lib/data/context";
import { fieldErrors, formToObject, projectSchema } from "@/lib/validation";
import { friendlyError, type ActionResult } from "@/lib/utils";

export type ProjectFormState = { ok?: boolean; error?: string; fieldErrors?: Record<string, string>; id?: string } | undefined;

export async function saveProject(_: ProjectFormState, formData: FormData): Promise<ProjectFormState> {
  const ctx = await getAppContext();
  if (!ctx) return { error: "Your session has expired. Please sign in again." };
  if (ctx.preview) return { error: PREVIEW_READ_ONLY };
  if (!isManagerRole(ctx.role)) return { error: "Only managers can create or edit projects." };

  const rawId = formData.get("id");
  const id = typeof rawId === "string" && rawId ? rawId : null;
  if (id && !z.uuid().safeParse(id).success) return { error: "Invalid project." };

  const parsed = projectSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const v = parsed.data;
  const row = {
    name: v.name,
    description: v.description,
    status: v.status,
    department_id: v.departmentId,
    color: v.color,
    start_date: v.startDate,
    due_date: v.dueDate,
  };

  const supabase = await createClient();
  // The database enforces the plan's project limit (PROJECT_LIMIT) and permissions (RLS).
  const res = id
    ? await supabase.from("projects").update(row).eq("id", id).eq("company_id", ctx.company.id).select("id").maybeSingle()
    : await supabase.from("projects").insert({ ...row, company_id: ctx.company.id, created_by: ctx.user.id }).select("id").single();
  if (res.error) return { error: friendlyError(res.error, "Could not save the project.") };
  if (!res.data) return { error: "Project not found or you don't have access to it." };

  revalidatePath("/projects", "layout");
  revalidatePath("/tasks");
  revalidatePath("/dashboard");
  return { ok: true, id: res.data.id };
}

export async function deleteProject(projectId: string): Promise<ActionResult> {
  const ctx = await getAppContext();
  if (!ctx || !isAdminRole(ctx.role)) return { ok: false, error: "Only owners and administrators can delete projects." };
  if (ctx.preview) return { ok: false, error: PREVIEW_READ_ONLY };
  if (!z.uuid().safeParse(projectId).success) return { ok: false, error: "Invalid project." };
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("projects")
    .delete({ count: "exact" })
    .eq("id", projectId)
    .eq("company_id", ctx.company.id);
  if (error) return { ok: false, error: friendlyError(error) };
  if (!count) return { ok: false, error: "Project not found." };
  revalidatePath("/projects", "layout");
  revalidatePath("/tasks");
  revalidatePath("/dashboard");
  return { ok: true };
}
