/**
 * WorkloadIQ workload engine.
 *
 *   workload % = assigned remaining work hours in the window
 *                ÷ available working hours in the window × 100
 *
 * How hours are placed in a window:
 *  - Completed tasks contribute nothing.
 *  - Remaining hours = estimate × (1 − progress%). Shared tasks are split evenly
 *    between assignees.
 *  - Remaining hours are spread evenly over the working days from today (or the
 *    task's start date) to its deadline — so a 40h task due in a month does not
 *    count as 40h of *this week's* work, but a task due Friday does.
 *  - Overdue work is due now: it lands entirely on today.
 *  - Tasks without a deadline are spread over a configurable horizon (default 10
 *    working days).
 * Available hours = weekly hours ÷ working days per week × working days in the
 * window, excluding the employee's time off.
 *
 * Everything here is pure and deterministic: the same data and "today" always
 * produce the same numbers.
 */
import { addDays, countWorkingDays, fromDay, isoWeekday, toDay, type ISODate } from "./dates";

export type TaskStatus = "not_started" | "in_progress" | "waiting" | "completed";
export type DisplayStatus = TaskStatus | "overdue";
export type Priority = "low" | "medium" | "high" | "urgent";
export type WorkloadStatus = "low" | "healthy" | "high" | "overloaded";

export interface EngineSettings {
  thresholdHealthy: number;
  thresholdHigh: number;
  thresholdOverloaded: number;
  workingDays: number[];
  noDeadlineHorizonDays: number;
  maxConcurrentTasks: number;
}

export const DEFAULT_SETTINGS: EngineSettings = {
  thresholdHealthy: 50,
  thresholdHigh: 80,
  thresholdOverloaded: 100,
  workingDays: [1, 2, 3, 4, 5],
  noDeadlineHorizonDays: 10,
  maxConcurrentTasks: 6,
};

export interface EngineEmployee {
  id: string;
  fullName: string;
  jobTitle: string | null;
  /** Main department (used where one department is shown). */
  departmentId: string | null;
  /** Every department the person belongs to, main included. Defaults to the main one. */
  departmentIds?: string[];
  weeklyHours: number;
  status: "active" | "inactive";
}

/** All of a person's departments, main first, without duplicates. */
export function departmentsOf(e: Pick<EngineEmployee, "departmentId" | "departmentIds">): string[] {
  const out: string[] = [];
  for (const id of [e.departmentId, ...(e.departmentIds ?? [])]) if (id && !out.includes(id)) out.push(id);
  return out;
}

/** Is this person in the given department (main or additional)? */
export function inDepartment(e: Pick<EngineEmployee, "departmentId" | "departmentIds">, deptId: string): boolean {
  return departmentsOf(e).includes(deptId);
}

export interface EngineTask {
  id: string;
  title: string;
  status: TaskStatus;
  priority: Priority;
  estimatedHours: number;
  actualHours: number | null;
  progress: number;
  startDate: ISODate | null;
  dueDate: ISODate | null;
  projectId: string | null;
  assigneeIds: string[];
  completedAt: string | null;
  createdAt: string;
  waitingOnEmployeeId: string | null;
  updatedAt: string;
}

export interface EngineTimeOff {
  employeeId: string;
  startDate: ISODate;
  endDate: ISODate;
}

export interface Window {
  start: ISODate;
  end: ISODate; // inclusive
}

// ---------------------------------------------------------------------------
// Task-level helpers
// ---------------------------------------------------------------------------

export function isOverdue(task: Pick<EngineTask, "status" | "dueDate">, today: ISODate): boolean {
  return task.status !== "completed" && task.dueDate !== null && task.dueDate < today;
}

export function displayStatus(task: Pick<EngineTask, "status" | "dueDate">, today: ISODate): DisplayStatus {
  return isOverdue(task, today) ? "overdue" : task.status;
}

export function remainingHours(task: Pick<EngineTask, "status" | "estimatedHours" | "progress">): number {
  if (task.status === "completed") return 0;
  const progress = Math.min(Math.max(task.progress, 0), 100);
  // Compute in integer percent-hours to avoid floating-point noise (e.g. 0.9999999…).
  return Math.round(Math.max(task.estimatedHours, 0) * (100 - progress)) / 100;
}

/** Remaining hours attributed to one assignee (even split). */
export function remainingShare(task: EngineTask): number {
  const n = task.assigneeIds.length;
  return n > 0 ? remainingHours(task) / n : 0;
}

/**
 * Hours of a task's remaining work (for one assignee) that fall within a window.
 */
export function hoursInWindow(
  task: EngineTask,
  share: number,
  window: Window,
  today: ISODate,
  settings: EngineSettings,
  offDays?: Set<number>,
): number {
  if (share <= 0) return 0;
  const workingDays = new Set(settings.workingDays);
  const todayN = toDay(today);
  const wStart = toDay(window.start);
  const wEnd = toDay(window.end);

  // Overdue: all remaining work is due now.
  if (task.dueDate && toDay(task.dueDate) < todayN) {
    return todayN >= wStart && todayN <= wEnd ? share : 0;
  }

  let startN = Math.max(todayN, task.startDate ? toDay(task.startDate) : todayN);
  let endN: number;
  if (task.dueDate) {
    endN = toDay(task.dueDate);
  } else {
    // Spread over the next N working days.
    endN = startN;
    let counted = workingDays.has(isoWeekday(startN)) ? 1 : 0;
    while (counted < settings.noDeadlineHorizonDays) {
      endN++;
      if (workingDays.has(isoWeekday(endN))) counted++;
    }
  }
  if (startN > endN) startN = endN;

  // Spread over the days the person is actually available (time off excluded).
  // If they are away for the whole span, fall back to ordinary working days so
  // the work still shows up somewhere rather than vanishing.
  let excluded = offDays && offDays.size > 0 ? offDays : undefined;
  let totalDays = countWorkingDays(startN, endN, workingDays, excluded);
  if (totalDays === 0 && excluded) {
    excluded = undefined;
    totalDays = countWorkingDays(startN, endN, workingDays);
  }
  if (totalDays === 0) {
    // Scheduled entirely on non-working days: count it on its deadline.
    return endN >= wStart && endN <= wEnd ? share : 0;
  }
  const perDay = share / totalDays;
  const overlap = countWorkingDays(Math.max(startN, wStart), Math.min(endN, wEnd), workingDays, excluded);
  return perDay * overlap;
}

// ---------------------------------------------------------------------------
// Capacity
// ---------------------------------------------------------------------------

export function timeOffDaySet(employeeId: string, timeOff: EngineTimeOff[]): Set<number> {
  const set = new Set<number>();
  for (const t of timeOff) {
    if (t.employeeId !== employeeId) continue;
    for (let d = toDay(t.startDate); d <= toDay(t.endDate); d++) set.add(d);
  }
  return set;
}

export function capacityInWindow(
  employee: Pick<EngineEmployee, "weeklyHours">,
  window: Window,
  settings: EngineSettings,
  timeOffDays: Set<number>,
): number {
  const workingDays = new Set(settings.workingDays);
  if (workingDays.size === 0) return 0;
  const daily = employee.weeklyHours / workingDays.size;
  return daily * countWorkingDays(toDay(window.start), toDay(window.end), workingDays, timeOffDays);
}

export function workloadPercent(demand: number, capacity: number): number {
  if (capacity <= 0) return demand > 0 ? 999 : 0;
  return Math.min((demand / capacity) * 100, 999);
}

export function workloadStatus(pct: number, s: EngineSettings): WorkloadStatus {
  if (pct >= s.thresholdOverloaded) return "overloaded";
  if (pct >= s.thresholdHigh) return "high";
  if (pct >= s.thresholdHealthy) return "healthy";
  return "low";
}

// ---------------------------------------------------------------------------
// Employee analysis
// ---------------------------------------------------------------------------

export interface PeriodLoad {
  capacityHours: number;
  demandHours: number;
  workloadPct: number;
  status: WorkloadStatus;
  availableHours: number;
}

export interface EmployeeWorkload {
  employeeId: string;
  week: PeriodLoad; // "current" workload: next 7 days
  month: PeriodLoad; // next 30 days
  remainingHours: number; // all outstanding assigned work
  activeTasks: number;
  inProgressTasks: number;
  waitingTasks: number;
  overdueTasks: number;
  completedTasks: number;
  completedLast30: number;
  lateCompletionsLast60: number;
  completionsLast60: number;
  onTimeOffToday: boolean;
  overrunTasks: number; // completed tasks whose actual hours exceeded estimate by >25%
}

export function currentWindows(today: ISODate): { week: Window; month: Window } {
  return {
    week: { start: today, end: addDays(today, 6) },
    month: { start: today, end: addDays(today, 29) },
  };
}

function period(demand: number, capacity: number, s: EngineSettings): PeriodLoad {
  const pct = workloadPercent(demand, capacity);
  return {
    capacityHours: round1(capacity),
    demandHours: round1(demand),
    workloadPct: Math.round(pct),
    status: workloadStatus(pct, s),
    availableHours: round1(Math.max(capacity - demand, 0)),
  };
}

export function analyzeEmployee(
  employee: EngineEmployee,
  tasks: EngineTask[],
  timeOff: EngineTimeOff[],
  today: ISODate,
  settings: EngineSettings,
): EmployeeWorkload {
  const { week, month } = currentWindows(today);
  const offDays = timeOffDaySet(employee.id, timeOff);
  const mine = tasks.filter((t) => t.assigneeIds.includes(employee.id));
  const todayN = toDay(today);
  const day30 = fromDay(todayN - 30);
  const day60 = fromDay(todayN - 60);

  let weekDemand = 0;
  let monthDemand = 0;
  let remaining = 0;
  let active = 0;
  let inProgress = 0;
  let waiting = 0;
  let overdue = 0;
  let completed = 0;
  let completedLast30 = 0;
  let late60 = 0;
  let done60 = 0;
  let overruns = 0;

  for (const t of mine) {
    if (t.status === "completed") {
      completed++;
      const doneDate = t.completedAt?.slice(0, 10) ?? null;
      if (doneDate && doneDate >= day30) completedLast30++;
      if (doneDate && doneDate >= day60) {
        done60++;
        if (t.dueDate && doneDate > t.dueDate) late60++;
      }
      if (t.actualHours !== null && t.estimatedHours > 0 && t.actualHours > t.estimatedHours * 1.25) overruns++;
      continue;
    }
    active++;
    if (t.status === "in_progress") inProgress++;
    if (t.status === "waiting") waiting++;
    if (isOverdue(t, today)) overdue++;
    const share = remainingShare(t);
    remaining += share;
    weekDemand += hoursInWindow(t, share, week, today, settings, offDays);
    monthDemand += hoursInWindow(t, share, month, today, settings, offDays);
  }

  const inactive = employee.status !== "active";
  const weekCap = inactive ? 0 : capacityInWindow(employee, week, settings, offDays);
  const monthCap = inactive ? 0 : capacityInWindow(employee, month, settings, offDays);

  return {
    employeeId: employee.id,
    week: period(weekDemand, weekCap, settings),
    month: period(monthDemand, monthCap, settings),
    remainingHours: round1(remaining),
    activeTasks: active,
    inProgressTasks: inProgress,
    waitingTasks: waiting,
    overdueTasks: overdue,
    completedTasks: completed,
    completedLast30,
    lateCompletionsLast60: late60,
    completionsLast60: done60,
    onTimeOffToday: offDays.has(todayN),
    overrunTasks: overruns,
  };
}

/**
 * Demand vs capacity for each of the next `weeks` calendar weeks (Mon–Sun),
 * starting with the current week (counted from today).
 */
export function weeklyForecast(
  employee: EngineEmployee,
  tasks: EngineTask[],
  timeOff: EngineTimeOff[],
  today: ISODate,
  settings: EngineSettings,
  weeks = 6,
): { weekStart: ISODate; capacityHours: number; demandHours: number; workloadPct: number }[] {
  const offDays = timeOffDaySet(employee.id, timeOff);
  const mine = tasks.filter((t) => t.assigneeIds.includes(employee.id) && t.status !== "completed");
  const todayN = toDay(today);
  const monday = todayN - (isoWeekday(todayN) - 1);
  const out = [];
  for (let i = 0; i < weeks; i++) {
    const startN = i === 0 ? todayN : monday + i * 7;
    const endN = monday + i * 7 + 6;
    const w = { start: fromDay(startN), end: fromDay(endN) };
    const cap = employee.status === "active" ? capacityInWindow(employee, w, settings, offDays) : 0;
    const demand = mine.reduce((sum, t) => sum + hoursInWindow(t, remainingShare(t), w, today, settings, offDays), 0);
    out.push({
      weekStart: fromDay(monday + i * 7),
      capacityHours: round1(cap),
      demandHours: round1(demand),
      workloadPct: Math.round(workloadPercent(demand, cap)),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Company-level analysis
// ---------------------------------------------------------------------------

export interface CompanyInput {
  employees: EngineEmployee[];
  tasks: EngineTask[];
  timeOff: EngineTimeOff[];
  departments: { id: string; name: string; color: string }[];
  projects: {
    id: string;
    name: string;
    color: string;
    status: string;
    startDate: ISODate | null;
    dueDate: ISODate | null;
    departmentId: string | null;
    createdAt: string;
  }[];
  settings: EngineSettings;
  today: ISODate;
}

export interface DepartmentWorkload {
  departmentId: string | null;
  name: string;
  color: string;
  employeeCount: number;
  capacityHours: number;
  demandHours: number;
  workloadPct: number;
  status: WorkloadStatus;
  overloadedCount: number;
  highCount: number;
  overdueTasks: number;
  activeTasks: number;
}

export type ScheduleHealth = "on_track" | "at_risk" | "behind" | "completed" | "no_deadline";

export interface ProjectWorkload {
  projectId: string;
  name: string;
  color: string;
  status: string;
  dueDate: ISODate | null;
  totalTasks: number;
  completedTasks: number;
  activeTasks: number;
  overdueTasks: number;
  waitingTasks: number;
  estimatedHours: number;
  remainingHours: number;
  actualHours: number; // tracked actuals on completed tasks
  estimatedOfTracked: number; // estimate for those same tasks
  progressPct: number; // weighted by estimate
  expectedProgressPct: number | null; // by elapsed time
  weekDemandHours: number;
  health: ScheduleHealth;
  contributors: number;
}

export interface CompanySummary {
  totalEmployees: number;
  activeEmployees: number;
  activeTasks: number;
  completedTasks: number;
  overdueTasks: number;
  unassignedTasks: number;
  approachingCapacity: number;
  overCapacity: number;
  availableCapacity: number;
  averageWorkloadPct: number;
  totalCapacityHours: number;
  totalDemandHours: number;
  companyWorkloadPct: number;
  totalAvailableHours: number;
}

export interface CompanyAnalysis {
  today: ISODate;
  settings: EngineSettings;
  employees: (EngineEmployee & { workload: EmployeeWorkload })[];
  departments: DepartmentWorkload[];
  projects: ProjectWorkload[];
  summary: CompanySummary;
}

export function analyzeCompany(input: CompanyInput): CompanyAnalysis {
  const { employees, tasks, timeOff, settings, today } = input;
  const analyzed = employees.map((e) => ({
    ...e,
    workload: analyzeEmployee(e, tasks, timeOff, today, settings),
  }));
  const active = analyzed.filter((e) => e.status === "active");

  // Departments (including "No department"). Someone in several departments
  // counts fully in each of them, so each department shows everyone it relies on.
  const deptMap = new Map<string | null, DepartmentWorkload>();
  const deptInfo = new Map(input.departments.map((d) => [d.id, d]));
  const keysOf = (e: EngineEmployee): (string | null)[] => {
    const ids = departmentsOf(e).filter((id) => deptInfo.has(id));
    return ids.length ? ids : [null];
  };
  for (const e of active) for (const key of keysOf(e)) {
    const info = key ? deptInfo.get(key)! : { name: "No department", color: "#8a94a8" };
    const d =
      deptMap.get(key) ??
      ({
        departmentId: key,
        name: info.name,
        color: info.color,
        employeeCount: 0,
        capacityHours: 0,
        demandHours: 0,
        workloadPct: 0,
        status: "low",
        overloadedCount: 0,
        highCount: 0,
        overdueTasks: 0,
        activeTasks: 0,
      } satisfies DepartmentWorkload);
    d.employeeCount++;
    d.capacityHours += e.workload.week.capacityHours;
    d.demandHours += e.workload.week.demandHours;
    if (e.workload.week.status === "overloaded") d.overloadedCount++;
    if (e.workload.week.status === "high") d.highCount++;
    deptMap.set(key, d);
  }
  // Count tasks per department once (a task shared within a department counts once).
  const empDept = new Map(active.map((e) => [e.id, keysOf(e)]));
  for (const t of tasks) {
    if (t.status === "completed") continue;
    const depts = new Set(t.assigneeIds.flatMap((id) => empDept.get(id) ?? []));
    for (const k of depts) {
      const d = deptMap.get(k);
      if (!d) continue;
      d.activeTasks++;
      if (isOverdue(t, today)) d.overdueTasks++;
    }
  }
  const departments = [...deptMap.values()]
    .map((d) => {
      const pct = workloadPercent(d.demandHours, d.capacityHours);
      return {
        ...d,
        capacityHours: round1(d.capacityHours),
        demandHours: round1(d.demandHours),
        workloadPct: Math.round(pct),
        status: workloadStatus(pct, settings),
      };
    })
    .sort((a, b) => b.workloadPct - a.workloadPct);

  // Projects
  const { week } = currentWindows(today);
  const todayN = toDay(today);
  const projects: ProjectWorkload[] = input.projects.map((p) => {
    const pts = tasks.filter((t) => t.projectId === p.id);
    let est = 0;
    let weighted = 0;
    let remaining = 0;
    let actual = 0;
    let estTracked = 0;
    let weekDemand = 0;
    let overdue = 0;
    let waiting = 0;
    let completed = 0;
    const contributors = new Set<string>();
    for (const t of pts) {
      est += t.estimatedHours;
      weighted += t.estimatedHours * (t.status === "completed" ? 100 : t.progress);
      remaining += remainingHours(t);
      t.assigneeIds.forEach((id) => contributors.add(id));
      if (t.status === "completed") {
        completed++;
        if (t.actualHours !== null) {
          actual += t.actualHours;
          estTracked += t.estimatedHours;
        }
      } else {
        if (isOverdue(t, today)) overdue++;
        if (t.status === "waiting") waiting++;
        const share = remainingShare(t);
        weekDemand += hoursInWindow(t, share, week, today, settings) * t.assigneeIds.length;
      }
    }
    const progressPct = est > 0 ? weighted / est : pts.length ? (completed / pts.length) * 100 : 0;
    let expected: number | null = null;
    const startRef = p.startDate ?? p.createdAt.slice(0, 10);
    if (p.dueDate) {
      const span = toDay(p.dueDate) - toDay(startRef);
      expected = span > 0 ? Math.min(Math.max(((todayN - toDay(startRef)) / span) * 100, 0), 100) : 100;
    }
    let health: ScheduleHealth;
    const allDone = pts.length > 0 && completed === pts.length;
    if (p.status === "completed" || allDone) health = "completed";
    else if (overdue > 0 || (p.dueDate !== null && p.dueDate < today && remaining > 0)) health = "behind";
    else if (expected === null) health = "no_deadline";
    else if (progressPct + 15 < expected) health = "at_risk";
    else health = "on_track";
    return {
      projectId: p.id,
      name: p.name,
      color: p.color,
      status: p.status,
      dueDate: p.dueDate,
      totalTasks: pts.length,
      completedTasks: completed,
      activeTasks: pts.length - completed,
      overdueTasks: overdue,
      waitingTasks: waiting,
      estimatedHours: round1(est),
      remainingHours: round1(remaining),
      actualHours: round1(actual),
      estimatedOfTracked: round1(estTracked),
      progressPct: Math.round(progressPct),
      expectedProgressPct: expected === null ? null : Math.round(expected),
      weekDemandHours: round1(weekDemand),
      health,
      contributors: contributors.size,
    };
  });

  const totalCap = active.reduce((s, e) => s + e.workload.week.capacityHours, 0);
  const totalDemand = active.reduce((s, e) => s + e.workload.week.demandHours, 0);
  const withCapacity = active.filter((e) => e.workload.week.capacityHours > 0);
  const openTasks = tasks.filter((t) => t.status !== "completed");

  const summary: CompanySummary = {
    totalEmployees: employees.length,
    activeEmployees: active.length,
    activeTasks: openTasks.length,
    completedTasks: tasks.length - openTasks.length,
    overdueTasks: openTasks.filter((t) => isOverdue(t, today)).length,
    unassignedTasks: openTasks.filter((t) => t.assigneeIds.length === 0).length,
    approachingCapacity: active.filter((e) => e.workload.week.status === "high").length,
    overCapacity: active.filter((e) => e.workload.week.status === "overloaded").length,
    availableCapacity: active.filter((e) => e.workload.week.status === "low" && e.workload.week.capacityHours > 0).length,
    averageWorkloadPct: withCapacity.length
      ? Math.round(withCapacity.reduce((s, e) => s + Math.min(e.workload.week.workloadPct, 300), 0) / withCapacity.length)
      : 0,
    totalCapacityHours: round1(totalCap),
    totalDemandHours: round1(totalDemand),
    companyWorkloadPct: Math.round(workloadPercent(totalDemand, totalCap)),
    totalAvailableHours: round1(active.reduce((s, e) => s + e.workload.week.availableHours, 0)),
  };

  return { today, settings, employees: analyzed, departments, projects, summary };
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
