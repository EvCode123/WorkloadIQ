import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { isManagerRole, type AppContext } from "@/lib/data/context";
import { todayInTimeZone } from "@/lib/workload/dates";
import {
  analyzeCompany,
  type CompanyAnalysis,
  type EngineEmployee,
  type EngineTask,
  type EngineTimeOff,
  type EngineSettings,
} from "@/lib/workload/engine";
import type { DistributionContext } from "@/lib/workload/distribution";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

export interface CompanyData {
  today: string;
  employees: (EngineEmployee & { departmentIds: string[]; jobTitles: string[]; email: string | null; userId: string | null; createdAt: string })[];
  departments: { id: string; name: string; color: string }[];
  projects: {
    id: string;
    name: string;
    description: string | null;
    color: string;
    status: string;
    startDate: string | null;
    dueDate: string | null;
    departmentId: string | null;
    createdAt: string;
  }[];
  tasks: (EngineTask & { description: string | null; createdBy: string | null; waitingReason: string | null })[];
  timeOff: (EngineTimeOff & { id: string; note: string | null })[];
  skills: { id: string; name: string }[];
  employeeSkills: Map<string, Set<string>>;
  taskSkills: Map<string, string[]>;
  analysis: CompanyAnalysis;
}

/**
 * Loads a company's workload data (through RLS — so an employee-role user only
 * receives their own tasks) and runs the workload engine on it.
 */
export const loadCompanyData = cache(async (ctx: AppContext): Promise<CompanyData> =>
  fetchCompanyData(await createClient(), ctx.company, ctx.engineSettings, {
    namesOnly: !isManagerRole(ctx.role),
    asEmployee: ctx.preview ? { employeeId: ctx.preview.employeeId, userId: ctx.preview.userId } : undefined,
  }),
);

type AnyClient = SupabaseClient<Database>;

/** Shared loader. Pages pass the user's RLS client; the daily job passes the service-role client. */
export async function fetchCompanyData(
  supabase: AnyClient,
  company: { id: string; timezone: string },
  engineSettings: EngineSettings,
  opts: {
    namesOnly?: boolean;
    /**
     * Employee view: the caller is a manager who can read everything, so trim the
     * data to exactly what this employee's own login would receive through RLS.
     * employeeId null = a generic employee with no tasks of their own.
     */
    asEmployee?: { employeeId: string | null; userId: string | null };
  } = {},
): Promise<CompanyData> {
  const cid = company.id;

  const [emps, depts, projs, tasks, assigns, timeOff, skills, empSkills, taskSkills, empDepts] = await Promise.all([
    supabase.from("employees").select("*").eq("company_id", cid).order("full_name"),
    supabase.from("departments").select("id, name, color").eq("company_id", cid).order("name"),
    supabase.from("projects").select("*").eq("company_id", cid).order("created_at", { ascending: false }),
    supabase.from("tasks").select("*").eq("company_id", cid).order("created_at", { ascending: false }).limit(5000),
    supabase.from("task_assignments").select("task_id, employee_id").eq("company_id", cid),
    supabase.from("employee_time_off").select("*").eq("company_id", cid),
    supabase.from("skills").select("id, name").eq("company_id", cid).order("name"),
    supabase.from("employee_skills").select("employee_id, skill_id").eq("company_id", cid),
    supabase.from("task_skills").select("task_id, skill_id").eq("company_id", cid),
    supabase.from("employee_departments").select("employee_id, department_id, created_at").eq("company_id", cid).order("created_at"),
  ]);

  // Employees can read only their own employee record (RLS). Colleagues they work
  // with are shown by name, from a lookup that returns names and job titles only.
  const directory = opts.namesOnly ? await supabase.rpc("colleague_directory", { p_company: cid }) : null;

  const firstError = [emps, depts, projs, tasks, assigns, ...(directory ? [directory] : [])].find((r) => r.error)?.error;
  if (firstError) {
    console.error("loadCompanyData failed", firstError);
    throw new Error("Could not load company data.");
  }

  const assignees = new Map<string, string[]>();
  for (const a of assigns.data ?? []) {
    assignees.set(a.task_id, [...(assignees.get(a.task_id) ?? []), a.employee_id]);
  }

  const memberOf = new Map<string, string[]>();
  for (const m of empDepts.data ?? []) memberOf.set(m.employee_id, [...(memberOf.get(m.employee_id) ?? []), m.department_id]);

  const employees = (emps.data ?? []).map((e) => ({
    id: e.id,
    fullName: e.full_name,
    jobTitle: e.job_title,
    jobTitles: e.job_titles?.length ? e.job_titles : e.job_title ? [e.job_title] : [],
    // Main department first, then any others (falls back if the main one was removed).
    departmentId: e.department_id ?? memberOf.get(e.id)?.[0] ?? null,
    departmentIds: [...new Set([e.department_id, ...(memberOf.get(e.id) ?? [])].filter((x): x is string => Boolean(x)))],
    weeklyHours: Number(e.weekly_hours),
    status: e.status,
    email: e.email,
    userId: e.user_id,
    createdAt: e.created_at,
  }));
  if (directory?.data) {
    const known = new Set(employees.map((e) => e.id));
    for (const d of directory.data) {
      if (known.has(d.id)) continue;
      // Name-only entry: no email, hours or status are available to this user.
      employees.push({
        id: d.id,
        fullName: d.full_name,
        jobTitle: d.job_title ?? null,
        jobTitles: d.job_title ? [d.job_title] : [],
        departmentId: null,
        departmentIds: [],
        weeklyHours: 0,
        status: "active",
        email: null,
        userId: null,
        createdAt: "",
      });
    }
    employees.sort((a, b) => a.fullName.localeCompare(b.fullName));
  }

  const taskRows = (tasks.data ?? []).map((t) => ({
    id: t.id,
    title: t.title,
    description: t.description,
    status: t.status,
    priority: t.priority,
    estimatedHours: Number(t.estimated_hours),
    actualHours: t.actual_hours === null ? null : Number(t.actual_hours),
    progress: t.progress,
    startDate: t.start_date,
    dueDate: t.due_date,
    projectId: t.project_id,
    assigneeIds: assignees.get(t.id) ?? [],
    completedAt: t.completed_at,
    createdAt: t.created_at,
    updatedAt: t.updated_at,
    waitingOnEmployeeId: t.waiting_on_employee_id,
    waitingReason: t.waiting_reason,
    createdBy: t.created_by,
  }));

  const projects = (projs.data ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    color: p.color,
    status: p.status,
    startDate: p.start_date,
    dueDate: p.due_date,
    departmentId: p.department_id,
    createdAt: p.created_at,
  }));

  const timeOffRows = (timeOff.data ?? []).map((t) => ({
    id: t.id,
    employeeId: t.employee_id,
    startDate: t.start_date,
    endDate: t.end_date,
    note: t.note,
  }));

  const employeeSkillsRaw = new Map<string, Set<string>>();
  for (const r of empSkills.data ?? []) {
    if (!employeeSkillsRaw.has(r.employee_id)) employeeSkillsRaw.set(r.employee_id, new Set());
    employeeSkillsRaw.get(r.employee_id)!.add(r.skill_id);
  }

  if (opts.asEmployee) {
    const { employeeId, userId } = opts.asEmployee;
    // Same rules as the database policies for the employee role.
    const visible = taskRows.filter((t) => (employeeId && t.assigneeIds.includes(employeeId)) || (userId && t.createdBy === userId));
    taskRows.splice(0, taskRows.length, ...visible);
    // Colleagues appear by name and job title only, as from colleague_directory().
    for (let i = 0; i < employees.length; i++) {
      const e = employees[i];
      if (e.id === employeeId) continue;
      employees[i] = {
        ...e,
        jobTitles: e.jobTitle ? [e.jobTitle] : [],
        departmentId: null,
        departmentIds: [],
        weeklyHours: 0,
        status: "active",
        email: null,
        userId: null,
        createdAt: "",
      };
    }
    const ownTimeOff = timeOffRows.filter((t) => t.employeeId === employeeId);
    timeOffRows.splice(0, timeOffRows.length, ...ownTimeOff);
    for (const id of [...employeeSkillsRaw.keys()]) if (id !== employeeId) employeeSkillsRaw.delete(id);
  }

  const today = todayInTimeZone(company.timezone);
  const analysis = analyzeCompany({
    employees,
    tasks: taskRows,
    timeOff: timeOffRows,
    departments: depts.data ?? [],
    projects,
    settings: engineSettings,
    today,
  });

  const taskSkillMap = new Map<string, string[]>();
  for (const r of taskSkills.data ?? []) {
    taskSkillMap.set(r.task_id, [...(taskSkillMap.get(r.task_id) ?? []), r.skill_id]);
  }

  return {
    today,
    employees,
    departments: depts.data ?? [],
    projects,
    tasks: taskRows,
    timeOff: timeOffRows,
    skills: skills.data ?? [],
    employeeSkills: employeeSkillsRaw,
    taskSkills: taskSkillMap,
    analysis,
  };
}

export function distributionContext(data: CompanyData): DistributionContext {
  return {
    analysis: data.analysis,
    tasks: data.tasks,
    timeOff: data.timeOff,
    employeeSkills: data.employeeSkills,
    skillNames: new Map(data.skills.map((s) => [s.id, s.name])),
    departmentNames: new Map(data.departments.map((d) => [d.id, d.name])),
  };
}

/** Department a task "belongs to": its project's department, if any. */
export function taskDepartmentMap(data: CompanyData): Map<string, string | null> {
  const projectDept = new Map(data.projects.map((p) => [p.id, p.departmentId]));
  return new Map(data.tasks.map((t) => [t.id, t.projectId ? (projectDept.get(t.projectId) ?? null) : null]));
}

/**
 * Records today's workload for each active employee (one row per employee per
 * day, updated in place). Builds the history used by trends and reports.
 */
/**
 * Upserts today's per-employee snapshot. Pass a client created *before*
 * scheduling with after() — request cookies can't be read inside after()
 * during a page render.
 */
export async function recordWorkloadSnapshots(companyId: string, data: CompanyData, supabase: AnyClient) {
  const rows = data.analysis.employees
    .filter((e) => e.status === "active")
    .map((e) => ({
      company_id: companyId,
      employee_id: e.id,
      snapshot_date: data.today,
      capacity_hours: e.workload.week.capacityHours,
      demand_hours: e.workload.week.demandHours,
      remaining_hours: e.workload.remainingHours,
      workload_pct: Math.min(e.workload.week.workloadPct, 999),
      active_tasks: e.workload.activeTasks,
      overdue_tasks: e.workload.overdueTasks,
    }));
  if (rows.length === 0) return;
  const { error } = await supabase.from("workload_snapshots").upsert(rows, { onConflict: "employee_id,snapshot_date" });
  if (error) console.error("snapshot upsert failed", error.message);
}
