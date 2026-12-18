import "server-only";
import type { CompanyData } from "@/lib/data/company-data";
import type { Feature } from "@/lib/plans";
import { departmentsOf, inDepartment, isOverdue, remainingHours, round1, weeklyForecast } from "@/lib/workload/engine";
import { addDays, daysBetween, startOfWeek } from "@/lib/workload/dates";

export const REPORTS = [
  { key: "employees", label: "Employee workload", feature: "reports_basic" },
  { key: "departments", label: "Department workload", feature: "reports_basic" },
  { key: "completion", label: "Task completion", feature: "reports_basic" },
  { key: "overdue", label: "Overdue tasks", feature: "reports_basic" },
  { key: "projects", label: "Project performance", feature: "reports_advanced" },
  { key: "estimates", label: "Estimated vs actual", feature: "reports_advanced" },
  { key: "trends", label: "Workload trends", feature: "reports_advanced" },
  { key: "capacity", label: "Capacity planning", feature: "reports_advanced" },
] as const satisfies readonly { key: string; label: string; feature: Feature }[];

export type ReportKey = (typeof REPORTS)[number]["key"];

export interface ReportFilters {
  from: string;
  to: string;
  departmentId: string | null;
  employeeId: string | null;
}

export interface SnapshotLite {
  employee_id: string;
  snapshot_date: string;
  capacity_hours: number;
  demand_hours: number;
  workload_pct: number;
}

/** A report is a table (always exportable) plus optional chart data. */
export interface ReportResult {
  columns: { key: string; label: string; numeric?: boolean }[];
  rows: Record<string, string | number | null>[];
  chart?:
    | { type: "bars"; data: Record<string, string | number>[]; series: { key: string; label: string; colorIndex: number }[]; unit?: string }
    | { type: "trend"; data: Record<string, string | number | null>[]; series: { key: string; label: string; colorIndex: number }[]; reference?: number }
    | { type: "forecast"; data: { label: string; demand: number; capacity: number }[] };
  notes?: string[];
  totals?: { label: string; value: string }[];
}

export function parseFilters(sp: Record<string, string | undefined>, today: string): ReportFilters {
  const iso = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const uuid = (v: string | undefined) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : null);
  let from = iso(sp.from) ?? addDays(today, -29);
  let to = iso(sp.to) ?? today;
  if (from > to) [from, to] = [to, from];
  if (daysBetween(from, to) > 366) from = addDays(to, -366);
  return { from, to, departmentId: uuid(sp.dept), employeeId: uuid(sp.employee) };
}

export function computeReport(key: ReportKey, data: CompanyData, f: ReportFilters, snapshots: SnapshotLite[], overloadAt: number): ReportResult {
  const deptName = new Map(data.departments.map((d) => [d.id, d.name]));
  const people = data.analysis.employees.filter(
    (e) => (!f.departmentId || inDepartment(e, f.departmentId)) && (!f.employeeId || e.id === f.employeeId),
  );
  const ids = new Set(people.map((e) => e.id));
  const name = new Map(data.employees.map((e) => [e.id, e.fullName]));
  const projectName = new Map(data.projects.map((p) => [p.id, p.name]));
  const inScope = (assignees: string[]) => (f.departmentId || f.employeeId ? assignees.some((a) => ids.has(a)) : true);
  const tasks = data.tasks.filter((t) => inScope(t.assigneeIds));
  const completedInRange = tasks.filter((t) => t.status === "completed" && t.completedAt && t.completedAt.slice(0, 10) >= f.from && t.completedAt.slice(0, 10) <= f.to);

  switch (key) {
    case "employees": {
      const rows = people
        .filter((e) => e.status === "active")
        .map((e) => ({
          employee: e.fullName,
          department: departmentsOf(e).map((d) => deptName.get(d) ?? "").filter(Boolean).join(", "),
          weekly_hours: e.weeklyHours,
          week_capacity: e.workload.week.capacityHours,
          week_scheduled: e.workload.week.demandHours,
          week_pct: e.workload.week.workloadPct,
          month_pct: e.workload.month.workloadPct,
          remaining_hours: e.workload.remainingHours,
          active_tasks: e.workload.activeTasks,
          overdue_tasks: e.workload.overdueTasks,
          completed_in_range: completedInRange.filter((t) => t.assigneeIds.includes(e.id)).length,
        }))
        .sort((a, b) => b.week_pct - a.week_pct);
      return {
        columns: [
          { key: "employee", label: "Employee" },
          { key: "department", label: "Department" },
          { key: "weekly_hours", label: "Weekly hours", numeric: true },
          { key: "week_scheduled", label: "Scheduled (7d)", numeric: true },
          { key: "week_capacity", label: "Available (7d)", numeric: true },
          { key: "week_pct", label: "Workload 7d %", numeric: true },
          { key: "month_pct", label: "Workload 30d %", numeric: true },
          { key: "remaining_hours", label: "Remaining h", numeric: true },
          { key: "active_tasks", label: "Active", numeric: true },
          { key: "overdue_tasks", label: "Overdue", numeric: true },
          { key: "completed_in_range", label: "Completed in range", numeric: true },
        ],
        rows,
        chart: {
          type: "bars",
          data: rows.slice(0, 20).map((r) => ({ label: r.employee, week: r.week_pct, month: r.month_pct })),
          series: [
            { key: "week", label: "Next 7 days", colorIndex: 0 },
            { key: "month", label: "Next 30 days", colorIndex: 1 },
          ],
          unit: "%",
        },
        notes: ["Workload is a forward-looking figure as of today; the date range applies to completed tasks."],
      };
    }
    case "departments": {
      const rows = data.analysis.departments
        .filter((d) => !f.departmentId || d.departmentId === f.departmentId)
        .map((d) => ({
          department: d.name,
          people: d.employeeCount,
          capacity: d.capacityHours,
          scheduled: d.demandHours,
          workload_pct: d.workloadPct,
          overloaded: d.overloadedCount,
          near_capacity: d.highCount,
          active_tasks: d.activeTasks,
          overdue_tasks: d.overdueTasks,
        }));
      return {
        columns: [
          { key: "department", label: "Department" },
          { key: "people", label: "People", numeric: true },
          { key: "capacity", label: "Available (7d)", numeric: true },
          { key: "scheduled", label: "Scheduled (7d)", numeric: true },
          { key: "workload_pct", label: "Workload %", numeric: true },
          { key: "overloaded", label: "Overloaded", numeric: true },
          { key: "near_capacity", label: "Near capacity", numeric: true },
          { key: "active_tasks", label: "Active tasks", numeric: true },
          { key: "overdue_tasks", label: "Overdue", numeric: true },
        ],
        rows,
        chart: {
          type: "bars",
          data: rows.map((r) => ({ label: r.department, available: r.capacity, scheduled: r.scheduled })),
          series: [
            { key: "scheduled", label: "Scheduled hours", colorIndex: 0 },
            { key: "available", label: "Available hours", colorIndex: 1 },
          ],
          unit: "h",
        },
      };
    }
    case "completion": {
      // Weekly buckets across the range.
      const buckets = new Map<string, { onTime: number; late: number; noDeadline: number }>();
      for (let w = startOfWeek(f.from); w <= f.to; w = addDays(w, 7)) buckets.set(w, { onTime: 0, late: 0, noDeadline: 0 });
      for (const t of completedInRange) {
        const b = buckets.get(startOfWeek(t.completedAt!.slice(0, 10)));
        if (!b) continue;
        if (!t.dueDate) b.noDeadline++;
        else if (t.completedAt!.slice(0, 10) <= t.dueDate) b.onTime++;
        else b.late++;
      }
      const rows = [...buckets.entries()].map(([w, b]) => ({ week_starting: w, on_time: b.onTime, late: b.late, no_deadline: b.noDeadline, total: b.onTime + b.late + b.noDeadline }));
      const total = completedInRange.length;
      const withDue = completedInRange.filter((t) => t.dueDate);
      const onTime = withDue.filter((t) => t.completedAt!.slice(0, 10) <= t.dueDate!).length;
      return {
        columns: [
          { key: "week_starting", label: "Week starting" },
          { key: "on_time", label: "On time", numeric: true },
          { key: "late", label: "After deadline", numeric: true },
          { key: "no_deadline", label: "No deadline", numeric: true },
          { key: "total", label: "Total", numeric: true },
        ],
        rows,
        chart: {
          type: "bars",
          data: rows.map((r) => ({ label: r.week_starting.slice(5), on_time: r.on_time, late: r.late, no_deadline: r.no_deadline })),
          series: [
            { key: "on_time", label: "On time", colorIndex: 2 },
            { key: "late", label: "After deadline", colorIndex: 1 },
            { key: "no_deadline", label: "No deadline", colorIndex: 0 },
          ],
        },
        totals: [
          { label: "Completed", value: String(total) },
          { label: "On-time rate", value: withDue.length ? `${Math.round((onTime / withDue.length) * 100)}%` : "—" },
          { label: "Hours delivered (estimates)", value: `${round1(completedInRange.reduce((a, t) => a + t.estimatedHours, 0))}h` },
        ],
      };
    }
    case "overdue": {
      const rows = tasks
        .filter((t) => isOverdue(t, data.today))
        .map((t) => ({
          task: t.title,
          project: t.projectId ? (projectName.get(t.projectId) ?? "") : "",
          assignees: t.assigneeIds.map((a) => name.get(a) ?? "").join(", ") || "Unassigned",
          due_date: t.dueDate,
          days_late: daysBetween(t.dueDate!, data.today),
          status: t.status.replace("_", " "),
          remaining_hours: remainingHours(t),
          priority: t.priority,
        }))
        .sort((a, b) => b.days_late - a.days_late);
      return {
        columns: [
          { key: "task", label: "Task" },
          { key: "project", label: "Project" },
          { key: "assignees", label: "Assigned to" },
          { key: "due_date", label: "Deadline" },
          { key: "days_late", label: "Days late", numeric: true },
          { key: "status", label: "Status" },
          { key: "priority", label: "Priority" },
          { key: "remaining_hours", label: "Remaining h", numeric: true },
        ],
        rows,
        totals: [
          { label: "Overdue tasks", value: String(rows.length) },
          { label: "Overdue hours", value: `${round1(rows.reduce((a, r) => a + r.remaining_hours, 0))}h` },
        ],
        notes: ["Overdue reflects schedules and workload, not individual performance. Check estimates, priorities and dependencies first."],
      };
    }
    case "projects": {
      const rows = data.analysis.projects
        .filter((p) => p.status !== "archived")
        .filter((p) => !f.departmentId || data.projects.find((x) => x.id === p.projectId)?.departmentId === f.departmentId)
        .map((p) => ({
          project: p.name,
          status: p.status,
          schedule: p.health.replace("_", " "),
          target_date: p.dueDate,
          progress_pct: p.progressPct,
          expected_pct: p.expectedProgressPct,
          tasks: p.totalTasks,
          completed: p.completedTasks,
          overdue: p.overdueTasks,
          estimated_hours: p.estimatedHours,
          remaining_hours: p.remainingHours,
          estimate_variance_pct: p.estimatedOfTracked > 0 ? Math.round((p.actualHours / p.estimatedOfTracked - 1) * 100) : null,
        }));
      return {
        columns: [
          { key: "project", label: "Project" },
          { key: "schedule", label: "Schedule" },
          { key: "target_date", label: "Target" },
          { key: "progress_pct", label: "Progress %", numeric: true },
          { key: "expected_pct", label: "Expected %", numeric: true },
          { key: "tasks", label: "Tasks", numeric: true },
          { key: "completed", label: "Done", numeric: true },
          { key: "overdue", label: "Overdue", numeric: true },
          { key: "remaining_hours", label: "Remaining h", numeric: true },
          { key: "estimate_variance_pct", label: "Actual vs est. %", numeric: true },
        ],
        rows,
        chart: {
          type: "bars",
          data: rows.map((r) => ({ label: r.project, progress: r.progress_pct, expected: r.expected_pct ?? 0 })),
          series: [
            { key: "progress", label: "Actual progress", colorIndex: 0 },
            { key: "expected", label: "Expected by now", colorIndex: 1 },
          ],
          unit: "%",
        },
      };
    }
    case "estimates": {
      const tracked = completedInRange.filter((t) => t.actualHours != null && t.estimatedHours > 0);
      const rows = tracked
        .map((t) => ({
          task: t.title,
          project: t.projectId ? (projectName.get(t.projectId) ?? "") : "",
          assignees: t.assigneeIds.map((a) => name.get(a) ?? "").join(", "),
          completed_on: t.completedAt!.slice(0, 10),
          estimated_hours: t.estimatedHours,
          actual_hours: t.actualHours!,
          variance_pct: Math.round((t.actualHours! / t.estimatedHours - 1) * 100),
        }))
        .sort((a, b) => b.variance_pct - a.variance_pct);
      const byProject = new Map<string, { est: number; act: number }>();
      for (const r of rows) {
        const k = r.project || "No project";
        const cur = byProject.get(k) ?? { est: 0, act: 0 };
        cur.est += r.estimated_hours;
        cur.act += r.actual_hours;
        byProject.set(k, cur);
      }
      const est = rows.reduce((a, r) => a + r.estimated_hours, 0);
      const act = rows.reduce((a, r) => a + r.actual_hours, 0);
      return {
        columns: [
          { key: "task", label: "Task" },
          { key: "project", label: "Project" },
          { key: "assignees", label: "Assigned to" },
          { key: "completed_on", label: "Completed" },
          { key: "estimated_hours", label: "Estimated h", numeric: true },
          { key: "actual_hours", label: "Actual h", numeric: true },
          { key: "variance_pct", label: "Variance %", numeric: true },
        ],
        rows,
        chart: {
          type: "bars",
          data: [...byProject.entries()].map(([k, v]) => ({ label: k, estimated: round1(v.est), actual: round1(v.act) })),
          series: [
            { key: "estimated", label: "Estimated hours", colorIndex: 0 },
            { key: "actual", label: "Actual hours", colorIndex: 1 },
          ],
          unit: "h",
        },
        totals: [
          { label: "Tasks with actuals", value: `${tracked.length} of ${completedInRange.length}` },
          { label: "Overall variance", value: est > 0 ? `${act >= est ? "+" : ""}${Math.round((act / est - 1) * 100)}%` : "—" },
        ],
        notes: ["Only completed tasks with actual hours logged are included. Consistent overruns usually point to estimating or scope changes, not individual speed."],
      };
    }
    case "trends": {
      const byDate = new Map<string, { c: number; d: number; n: number; over: number }>();
      for (const s of snapshots) {
        if (!ids.has(s.employee_id) || s.snapshot_date < f.from || s.snapshot_date > f.to) continue;
        const cur = byDate.get(s.snapshot_date) ?? { c: 0, d: 0, n: 0, over: 0 };
        cur.c += Number(s.capacity_hours);
        cur.d += Number(s.demand_hours);
        cur.n += 1;
        if (Number(s.workload_pct) >= overloadAt) cur.over += 1;
        byDate.set(s.snapshot_date, cur);
      }
      const rows = [...byDate.entries()]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([date, v]) => ({ date, people: v.n, available_hours: round1(v.c), scheduled_hours: round1(v.d), workload_pct: v.c > 0 ? Math.round((v.d / v.c) * 100) : 0, overloaded_people: v.over }));
      return {
        columns: [
          { key: "date", label: "Date" },
          { key: "people", label: "People", numeric: true },
          { key: "available_hours", label: "Available (7d)", numeric: true },
          { key: "scheduled_hours", label: "Scheduled (7d)", numeric: true },
          { key: "workload_pct", label: "Workload %", numeric: true },
          { key: "overloaded_people", label: "Overloaded", numeric: true },
        ],
        rows,
        chart: { type: "trend", data: rows.map((r) => ({ label: r.date.slice(5), pct: r.workload_pct })), series: [{ key: "pct", label: "Workload", colorIndex: 0 }], reference: overloadAt },
        notes: rows.length === 0 ? ["No snapshots in this range yet. A snapshot is recorded each day the dashboard is opened or the daily job runs."] : undefined,
      };
    }
    case "capacity": {
      const weeks = new Map<string, { d: number; c: number }>();
      for (const e of people.filter((p) => p.status === "active")) {
        for (const w of weeklyForecast(e, data.tasks, data.timeOff, data.today, data.analysis.settings, 8)) {
          const cur = weeks.get(w.weekStart) ?? { d: 0, c: 0 };
          cur.d += w.demandHours;
          cur.c += w.capacityHours;
          weeks.set(w.weekStart, cur);
        }
      }
      const rows = [...weeks.entries()].map(([w, v], i) => ({
        week: i === 0 ? `${w} (rest of week)` : w,
        available_hours: round1(v.c),
        scheduled_hours: round1(v.d),
        spare_hours: round1(v.c - v.d),
        workload_pct: v.c > 0 ? Math.round((v.d / v.c) * 100) : 0,
        fte_gap: v.c > 0 && v.d > v.c ? round1((v.d - v.c) / 40) : 0,
      }));
      return {
        columns: [
          { key: "week", label: "Week starting" },
          { key: "available_hours", label: "Available h", numeric: true },
          { key: "scheduled_hours", label: "Scheduled h", numeric: true },
          { key: "spare_hours", label: "Spare h", numeric: true },
          { key: "workload_pct", label: "Workload %", numeric: true },
          { key: "fte_gap", label: "Extra 40h FTEs needed", numeric: true },
        ],
        rows,
        chart: { type: "forecast", data: rows.map((r, i) => ({ label: i === 0 ? "This week" : r.week.slice(5, 10), demand: r.scheduled_hours, capacity: r.available_hours })) },
        notes: ["Forecast uses current tasks only. Work not yet entered will add to later weeks, so treat spare capacity further out as an upper bound."],
      };
    }
  }
}

export function toCsv(r: ReportResult): string {
  const esc = (v: unknown) => {
    if (v === null || v === undefined) return "";
    let s = String(v);
    // Prevent CSV/formula injection when opened in spreadsheet apps.
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [r.columns.map((c) => esc(c.label)).join(","), ...r.rows.map((row) => r.columns.map((c) => esc(row[c.key])).join(","))].join("\r\n");
}
