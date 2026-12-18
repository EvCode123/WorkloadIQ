"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getAppContext, isAdminRole, isManagerRole, PREVIEW_READ_ONLY } from "@/lib/data/context";
import { employeeSchema, fieldErrors, formToObject, timeOffSchema } from "@/lib/validation";
import { friendlyError, type ActionResult } from "@/lib/utils";
import { z } from "zod";

export type FormState = { ok?: boolean; error?: string; fieldErrors?: Record<string, string>; id?: string } | undefined;

async function syncSkills(employeeId: string, companyId: string, skillIds: string[]) {
  const supabase = await createClient();
  await supabase.from("employee_skills").delete().eq("employee_id", employeeId);
  if (skillIds.length) {
    const { error } = await supabase
      .from("employee_skills")
      .insert(skillIds.map((skill_id) => ({ employee_id: employeeId, skill_id, company_id: companyId })));
    if (error) throw error;
  }
}

/**
 * Make the person's departments exactly: main + others. The database keeps the
 * main department in the list, and RLS stops scoped managers from touching
 * departments they don't manage.
 */
async function syncDepartments(employeeId: string, companyId: string, mainId: string | null, otherIds: string[]) {
  const supabase = await createClient();
  const wanted = [...new Set([mainId, ...otherIds].filter((x): x is string => Boolean(x)))];
  let del = supabase.from("employee_departments").delete().eq("employee_id", employeeId).eq("company_id", companyId);
  if (wanted.length) del = del.not("department_id", "in", `(${wanted.join(",")})`);
  const { error: delError } = await del;
  if (delError) throw delError;
  const { data: current } = await supabase.from("employee_departments").select("department_id").eq("employee_id", employeeId);
  const have = new Set((current ?? []).map((r) => r.department_id));
  const missing = wanted.filter((id) => !have.has(id));
  if (missing.length) {
    const { error } = await supabase
      .from("employee_departments")
      .insert(missing.map((department_id) => ({ employee_id: employeeId, department_id, company_id: companyId })));
    if (error) throw error;
  }
}

export async function saveEmployee(_: FormState, formData: FormData): Promise<FormState> {
  const ctx = await getAppContext();
  if (!ctx) return { error: "Your session has expired. Please sign in again." };
  if (ctx.preview) return { error: PREVIEW_READ_ONLY };
  const id = formData.get("id");
  const isEdit = typeof id === "string" && id.length > 0;

  if (!isEdit && !isAdminRole(ctx.role)) return { error: "Only owners and administrators can add employees." };
  if (isEdit && !isManagerRole(ctx.role)) return { error: "You don't have permission to edit employees." };

  const parsed = employeeSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const v = parsed.data;

  const supabase = await createClient();
  const row = {
    full_name: v.fullName,
    email: v.email,
    job_titles: v.jobTitles,
    department_id: v.departmentId,
    weekly_hours: v.weeklyHours,
    status: v.status,
  };

  try {
    let employeeId: string;
    if (isEdit) {
      const { data, error } = await supabase.from("employees").update(row).eq("id", id).eq("company_id", ctx.company.id).select("id").maybeSingle();
      if (error) throw error;
      if (!data) return { error: "You can only edit employees in departments you manage." };
      employeeId = data.id;
    } else {
      const { data, error } = await supabase.from("employees").insert({ ...row, company_id: ctx.company.id }).select("id").single();
      if (error) throw error;
      employeeId = data.id;
    }
    await syncSkills(employeeId, ctx.company.id, v.skillIds);
    await syncDepartments(employeeId, ctx.company.id, v.departmentId, v.otherDepartmentIds);
    revalidatePath("/employees");
    revalidatePath(`/employees/${employeeId}`);
    revalidatePath("/dashboard");
    return { ok: true, id: employeeId };
  } catch (e) {
    return { error: friendlyError(e, "Could not save this employee.") };
  }
}

export async function deleteEmployee(employeeId: string): Promise<ActionResult> {
  const ctx = await getAppContext();
  if (!ctx || !isAdminRole(ctx.role)) return { ok: false, error: "Only owners and administrators can remove employees." };
  if (ctx.preview) return { ok: false, error: PREVIEW_READ_ONLY };
  if (!z.uuid().safeParse(employeeId).success) return { ok: false, error: "Invalid employee." };
  const supabase = await createClient();
  const { data: emp } = await supabase.from("employees").select("user_id").eq("id", employeeId).eq("company_id", ctx.company.id).maybeSingle();
  if (!emp) return { ok: false, error: "Employee not found." };
  if (emp.user_id === ctx.user.id) return { ok: false, error: "You can't remove your own employee record. Mark it inactive instead." };
  const { error } = await supabase.from("employees").delete().eq("id", employeeId).eq("company_id", ctx.company.id);
  if (error) return { ok: false, error: friendlyError(error) };
  revalidatePath("/employees");
  revalidatePath("/dashboard");
  return { ok: true };
}

export async function addTimeOff(_: FormState, formData: FormData): Promise<FormState> {
  const ctx = await getAppContext();
  if (!ctx || !isManagerRole(ctx.role)) return { error: "You don't have permission to manage availability." };
  if (ctx.preview) return { error: PREVIEW_READ_ONLY };
  const parsed = timeOffSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const supabase = await createClient();
  const { error } = await supabase.from("employee_time_off").insert({
    company_id: ctx.company.id,
    employee_id: parsed.data.employeeId,
    start_date: parsed.data.startDate,
    end_date: parsed.data.endDate,
    note: parsed.data.note,
  });
  if (error) return { error: friendlyError(error, "Could not save time off.") };
  revalidatePath(`/employees/${parsed.data.employeeId}`);
  return { ok: true };
}

export async function deleteTimeOff(id: string, employeeId: string): Promise<ActionResult> {
  const ctx = await getAppContext();
  if (!ctx || !isManagerRole(ctx.role)) return { ok: false, error: "You don't have permission to manage availability." };
  if (ctx.preview) return { ok: false, error: PREVIEW_READ_ONLY };
  const supabase = await createClient();
  const { error } = await supabase.from("employee_time_off").delete().eq("id", id).eq("company_id", ctx.company.id);
  if (error) return { ok: false, error: friendlyError(error) };
  revalidatePath(`/employees/${employeeId}`);
  return { ok: true };
}
