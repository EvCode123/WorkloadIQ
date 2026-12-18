import { departmentsOf, isOverdue, remainingHours } from "@/lib/workload/engine";
import type { CompanyData } from "./company-data";
import type { TeamRow } from "@/components/workload/team-table";

export function buildTeamRows(data: CompanyData): TeamRow[] {
  const deptName = new Map(data.departments.map((d) => [d.id, d.name]));
  return data.analysis.employees.map((e) => ({
    id: e.id,
    name: e.fullName,
    jobTitle: e.jobTitle,
    department: departmentsOf(e).map((d) => deptName.get(d)).filter(Boolean).join(", ") || null,
    departmentId: e.departmentId,
    departmentIds: departmentsOf(e),
    activeTasks: e.workload.activeTasks,
    overdueTasks: e.workload.overdueTasks,
    remainingHours: e.workload.remainingHours,
    weeklyHours: e.weeklyHours,
    availableHours: e.workload.week.availableHours,
    capacityHours: e.workload.week.capacityHours,
    demandHours: e.workload.week.demandHours,
    pct: e.workload.week.workloadPct,
    status: e.workload.week.status,
    inactive: e.status !== "active",
    onTimeOff: e.workload.onTimeOffToday,
  }));
}

export interface TaskRow {
  id: string;
  title: string;
  status: "not_started" | "in_progress" | "waiting" | "completed";
  overdue: boolean;
  priority: "low" | "medium" | "high" | "urgent";
  estimatedHours: number;
  actualHours: number | null;
  remainingHours: number;
  progress: number;
  dueDate: string | null;
  startDate: string | null;
  projectId: string | null;
  projectName: string | null;
  projectColor: string | null;
  assignees: { id: string; name: string }[];
  updatedAt: string;
  createdAt: string;
}

export function buildTaskRows(data: CompanyData): TaskRow[] {
  const people = new Map(data.employees.map((e) => [e.id, e.fullName]));
  const projects = new Map(data.projects.map((p) => [p.id, p]));
  return data.tasks.map((t) => {
    const p = t.projectId ? projects.get(t.projectId) : undefined;
    return {
      id: t.id,
      title: t.title,
      status: t.status,
      overdue: isOverdue(t, data.today),
      priority: t.priority,
      estimatedHours: t.estimatedHours,
      actualHours: t.actualHours,
      remainingHours: remainingHours(t),
      progress: t.progress,
      dueDate: t.dueDate,
      startDate: t.startDate,
      projectId: t.projectId,
      projectName: p?.name ?? null,
      projectColor: p?.color ?? null,
      assignees: t.assigneeIds.map((id) => ({ id, name: people.get(id) ?? "Former employee" })),
      updatedAt: t.updatedAt,
      createdAt: t.createdAt,
    };
  });
}

/** Options needed by the task form (people with current workload, projects, skills). */
export function buildTaskFormOptions(data: CompanyData) {
  return {
    people: data.analysis.employees
      .filter((e) => e.status === "active")
      .map((e) => ({ id: e.id, name: e.fullName, pct: e.workload.week.workloadPct, status: e.workload.week.status }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    projects: data.projects
      .filter((p) => p.status !== "archived" && p.status !== "completed")
      .map((p) => ({ id: p.id, name: p.name })),
    skills: data.skills,
  };
}
