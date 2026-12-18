/**
 * Smart Distribution — ranks employees for a piece of work and explains why.
 * Suggestions only: nothing is ever reassigned without a manager's approval.
 */
import type { ISODate } from "./dates";
import {
  capacityInWindow,
  currentWindows,
  hoursInWindow,
  remainingShare,
  timeOffDaySet,
  workloadPercent,
  workloadStatus,
  round1,
  type CompanyAnalysis,
  type EngineTask,
  type EngineTimeOff,
  type Priority,
  type WorkloadStatus,
  inDepartment,
} from "./engine";

export interface TaskRequest {
  title: string;
  estimatedHours: number;
  dueDate: ISODate | null;
  startDate: ISODate | null;
  departmentId: string | null; // the department the work belongs to (e.g. from its project)
  skillIds: string[];
  priority: Priority;
  excludeEmployeeIds?: string[];
}

export interface Recommendation {
  employeeId: string;
  name: string;
  jobTitle: string | null;
  departmentName: string | null;
  currentPct: number;
  currentStatus: WorkloadStatus;
  projectedPct: number;
  projectedStatus: WorkloadStatus;
  availableHoursWeek: number;
  freeHoursUntilDue: number;
  taskHoursUntilDue: number;
  score: number;
  fit: "strong" | "good" | "possible" | "not_recommended";
  reasons: string[];
  warnings: string[];
}

export interface DistributionContext {
  analysis: CompanyAnalysis;
  tasks: EngineTask[];
  timeOff: EngineTimeOff[];
  employeeSkills: Map<string, Set<string>>; // employeeId → skillIds
  skillNames: Map<string, string>;
  departmentNames: Map<string, string>;
}

function titleKeywords(title: string): string[] {
  const stop = new Set(["the", "and", "for", "with", "from", "into", "this", "that", "task", "update", "review", "new"]);
  return title
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 3 && !stop.has(w));
}

export function recommendAssignees(
  ctx: DistributionContext,
  req: TaskRequest,
  limit = 5,
): Recommendation[] {
  const { analysis, tasks, timeOff } = ctx;
  const { today, settings } = analysis;
  const { week } = currentWindows(today);
  const exclude = new Set(req.excludeEmployeeIds ?? []);

  // Window up to the deadline (at least the current week).
  const dueWindowEnd =
    req.dueDate && req.dueDate >= today ? (req.dueDate > week.end ? req.dueDate : week.end) : week.end;
  const dueWindow = { start: today, end: dueWindowEnd };

  const probeTask: EngineTask = {
    id: "__new__",
    title: req.title,
    status: "not_started",
    priority: req.priority,
    estimatedHours: req.estimatedHours,
    actualHours: null,
    progress: 0,
    startDate: req.startDate,
    dueDate: req.dueDate,
    projectId: null,
    assigneeIds: ["__probe__"],
    completedAt: null,
    createdAt: new Date().toISOString(),
    waitingOnEmployeeId: null,
    updatedAt: new Date().toISOString(),
  };
  const keywords = titleKeywords(req.title);

  const out: Recommendation[] = [];
  for (const e of analysis.employees) {
    if (e.status !== "active" || exclude.has(e.id)) continue;
    const w = e.workload;
    if (w.week.capacityHours <= 0 && w.month.capacityHours <= 0) continue;

    const offDays = timeOffDaySet(e.id, timeOff);
    // How this task would land on *this* person's calendar (skips their time off).
    const newWeekHours = hoursInWindow(probeTask, req.estimatedHours, week, today, settings, offDays);
    const newDueHours = hoursInWindow(probeTask, req.estimatedHours, dueWindow, today, settings, offDays);
    const capDue = capacityInWindow(e, dueWindow, settings, offDays);
    const demandDue = tasks
      .filter((t) => t.status !== "completed" && t.assigneeIds.includes(e.id))
      .reduce((s, t) => s + hoursInWindow(t, remainingShare(t), dueWindow, today, settings, offDays), 0);
    const freeDue = Math.max(capDue - demandDue, 0);

    const projectedPct = Math.round(workloadPercent(w.week.demandHours + newWeekHours, w.week.capacityHours));
    const projectedStatus = workloadStatus(projectedPct, settings);

    const reasons: string[] = [];
    const warnings: string[] = [];
    let score = 0;

    // 1. Capacity before the deadline (0–40)
    const need = Math.max(newDueHours, 0.5);
    const capRatio = Math.min(freeDue / need, 2);
    score += (capRatio / 2) * 40;
    if (freeDue >= need) {
      reasons.push(
        `Has about ${round1(freeDue)}h free ${req.dueDate ? "before the deadline" : "over the next week"} (this task needs ~${round1(newDueHours)}h in that time)`,
      );
    } else {
      warnings.push(`Only ~${round1(freeDue)}h free before the deadline; the task needs ~${round1(newDueHours)}h`);
    }

    // 2. Resulting weekly workload (−30 … +15)
    if (projectedStatus === "overloaded") {
      score -= 30;
      warnings.push(`Would be overloaded this week (${w.week.workloadPct}% → ${projectedPct}%)`);
    } else if (projectedStatus === "high") {
      score -= 8;
      warnings.push(`Would approach capacity this week (${w.week.workloadPct}% → ${projectedPct}%)`);
    } else {
      score += 15 * (1 - projectedPct / Math.max(settings.thresholdHigh, 1));
      reasons.push(`Workload stays ${projectedStatus === "low" ? "low" : "healthy"} this week (${w.week.workloadPct}% → ${projectedPct}%)`);
    }

    // 3. Skills (0–25)
    if (req.skillIds.length > 0) {
      const has = ctx.employeeSkills.get(e.id) ?? new Set<string>();
      const matched = req.skillIds.filter((s) => has.has(s));
      score += (matched.length / req.skillIds.length) * 25;
      if (matched.length > 0) {
        reasons.push(
          `Has ${matched.length} of ${req.skillIds.length} required skill${req.skillIds.length > 1 ? "s" : ""}: ${matched
            .map((s) => ctx.skillNames.get(s) ?? "skill")
            .join(", ")}`,
        );
      } else {
        warnings.push("No matching skills recorded");
      }
    }

    // 4. Department (0–15)
    if (req.departmentId && inDepartment(e, req.departmentId)) {
      score += 15;
      reasons.push(`Works in ${ctx.departmentNames.get(req.departmentId) ?? "the same department"}`);
    }

    // 5. Job title relevance (0–8)
    if (e.jobTitle && keywords.some((k) => e.jobTitle!.toLowerCase().includes(k))) {
      score += 8;
      reasons.push(`Job title (${e.jobTitle}) matches the work`);
    }

    // 6. Concurrent assignments (−10 … +7)
    if (w.activeTasks >= settings.maxConcurrentTasks) {
      score -= 10;
      warnings.push(`Already has ${w.activeTasks} active tasks (limit guideline: ${settings.maxConcurrentTasks})`);
    } else {
      score += 7 * (1 - w.activeTasks / settings.maxConcurrentTasks);
    }
    if (w.overdueTasks > 0) {
      score -= Math.min(w.overdueTasks * 3, 9);
      warnings.push(`Has ${w.overdueTasks} overdue task${w.overdueTasks > 1 ? "s" : ""} already`);
    }
    if (w.onTimeOffToday) warnings.push("On time off today");

    const fit: Recommendation["fit"] =
      projectedStatus === "overloaded" || freeDue < need * 0.5
        ? "not_recommended"
        : score >= 55
          ? "strong"
          : score >= 35
            ? "good"
            : "possible";

    out.push({
      employeeId: e.id,
      name: e.fullName,
      jobTitle: e.jobTitle,
      departmentName: e.departmentId ? (ctx.departmentNames.get(e.departmentId) ?? null) : null,
      currentPct: w.week.workloadPct,
      currentStatus: w.week.status,
      projectedPct,
      projectedStatus,
      availableHoursWeek: w.week.availableHours,
      freeHoursUntilDue: round1(freeDue),
      taskHoursUntilDue: round1(newDueHours),
      score: Math.round(score),
      fit,
      reasons,
      warnings,
    });
  }

  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

// ---------------------------------------------------------------------------
// Rebalancing: suggest moving lower-priority, not-yet-started work away from
// overloaded people to people with room. Simulates each move so suggestions
// don't pile onto the same person.
// ---------------------------------------------------------------------------

export interface RebalanceSuggestion {
  taskId: string;
  taskTitle: string;
  priority: Priority;
  dueDate: ISODate | null;
  hours: number;
  fromEmployeeId: string;
  fromName: string;
  fromBefore: number;
  fromAfter: number;
  toEmployeeId: string;
  toName: string;
  toBefore: number;
  toAfter: number;
  reasons: string[];
}

const PRIORITY_RANK: Record<Priority, number> = { low: 0, medium: 1, high: 2, urgent: 3 };

export function suggestRebalancing(
  ctx: DistributionContext,
  taskSkills: Map<string, string[]>,
  taskDepartments: Map<string, string | null>,
  maxSuggestions = 8,
): RebalanceSuggestion[] {
  const { analysis, tasks, timeOff } = ctx;
  const { today, settings } = analysis;
  const { week } = currentWindows(today);

  const load = new Map(analysis.employees.map((e) => [e.id, { demand: e.workload.week.demandHours, cap: e.workload.week.capacityHours }]));
  const pct = (id: string) => {
    const l = load.get(id)!;
    return Math.round(workloadPercent(l.demand, l.cap));
  };

  const overloaded = analysis.employees
    .filter((e) => e.status === "active" && e.workload.week.status === "overloaded")
    .sort((a, b) => b.workload.week.workloadPct - a.workload.week.workloadPct);

  const suggestions: RebalanceSuggestion[] = [];
  for (const src of overloaded) {
    const srcOff = timeOffDaySet(src.id, timeOff);
    const movable = tasks
      .filter(
        (t) =>
          t.assigneeIds.length === 1 &&
          t.assigneeIds[0] === src.id &&
          t.status === "not_started" &&
          t.priority !== "urgent" &&
          t.estimatedHours > 0,
      )
      .map((t) => ({ t, weekHours: hoursInWindow(t, remainingShare(t), week, today, settings, srcOff) }))
      .filter((x) => x.weekHours > 0)
      .sort((a, b) => PRIORITY_RANK[a.t.priority] - PRIORITY_RANK[b.t.priority] || b.weekHours - a.weekHours);

    let moves = 0;
    for (const { t, weekHours } of movable) {
      if (pct(src.id) < settings.thresholdOverloaded || moves >= 2 || suggestions.length >= maxSuggestions) break;
      const recs = recommendAssignees(
        ctx,
        {
          title: t.title,
          estimatedHours: t.estimatedHours * (1 - t.progress / 100),
          dueDate: t.dueDate,
          startDate: t.startDate,
          departmentId: taskDepartments.get(t.id) ?? src.departmentId,
          skillIds: taskSkills.get(t.id) ?? [],
          priority: t.priority,
          excludeEmployeeIds: [src.id],
        },
        10,
      );
      const target = recs.find((r) => {
        const l = load.get(r.employeeId)!;
        const after = workloadPercent(l.demand + weekHours, l.cap);
        return r.fit !== "not_recommended" && after < settings.thresholdHigh;
      });
      if (!target) continue;

      const fromBefore = pct(src.id);
      const toBefore = pct(target.employeeId);
      load.get(src.id)!.demand -= weekHours;
      load.get(target.employeeId)!.demand += weekHours;
      suggestions.push({
        taskId: t.id,
        taskTitle: t.title,
        priority: t.priority,
        dueDate: t.dueDate,
        hours: round1(weekHours),
        fromEmployeeId: src.id,
        fromName: src.fullName,
        fromBefore,
        fromAfter: pct(src.id),
        toEmployeeId: target.employeeId,
        toName: target.name,
        toBefore,
        toAfter: pct(target.employeeId),
        reasons: [
          `${src.fullName} is at ${fromBefore}% this week; this ${t.priority}-priority task hasn't been started yet`,
          ...target.reasons.slice(0, 3),
        ],
      });
      moves++;
    }
  }
  return suggestions;
}

