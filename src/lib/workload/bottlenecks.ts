/**
 * Bottleneck detection. Each detector looks for a pattern in real task data and
 * explains it with the evidence behind it.
 *
 * Fairness principle: a late task is never treated as a verdict on a person.
 * Person-level findings always report the surrounding context (workload,
 * waiting/dependencies, estimate accuracy, task size) and are framed as
 * workload or process issues with supportive next steps.
 */
import { addDays, toDay, type ISODate } from "./dates";
import { isOverdue, type CompanyAnalysis, type EngineTask } from "./engine";

export type Severity = "critical" | "high" | "medium" | "low";

export interface Bottleneck {
  id: string;
  type:
    | "deadline_pressure"
    | "project_overdue"
    | "department_overload"
    | "estimate_overrun"
    | "too_many_assignments"
    | "waiting_dependency"
    | "sustained_overload"
    | "capacity_gap"
    | "uneven_distribution"
    | "unassigned_work";
  severity: Severity;
  title: string;
  summary: string;
  affected: { kind: "employee" | "project" | "department" | "company"; id: string | null; name: string }[];
  evidence: string[];
  nextSteps: string[];
}

export interface SnapshotRow {
  employeeId: string;
  snapshotDate: ISODate;
  workloadPct: number;
}

const SEVERITY_RANK: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };

function plural(n: number, word: string, pluralWord = word + "s") {
  return `${n} ${n === 1 ? word : pluralWord}`;
}

export function detectBottlenecks(
  analysis: CompanyAnalysis,
  tasks: EngineTask[],
  snapshots: SnapshotRow[],
): Bottleneck[] {
  const { today, settings } = analysis;
  const out: Bottleneck[] = [];
  const empById = new Map(analysis.employees.map((e) => [e.id, e]));
  const active = analysis.employees.filter((e) => e.status === "active");
  const name = (id: string) => empById.get(id)?.fullName ?? "Unknown";
  const day60 = addDays(today, -60);
  const day90 = addDays(today, -90);

  // 1. Deadlines being missed on someone's work — reported with context.
  for (const e of active) {
    const w = e.workload;
    const missed = w.lateCompletionsLast60 + w.overdueTasks;
    const base = w.completionsLast60 + w.overdueTasks;
    if (missed < 3 || missed / Math.max(base, 1) < 0.4) continue;

    const mine = tasks.filter((t) => t.assigneeIds.includes(e.id));
    const lateOrOverdue = mine.filter(
      (t) =>
        isOverdue(t, today) ||
        (t.status === "completed" && t.dueDate && t.completedAt && t.completedAt.slice(0, 10) > t.dueDate && t.completedAt.slice(0, 10) >= day60),
    );
    const shared = lateOrOverdue.filter((t) => t.assigneeIds.length > 1).length;
    const waiting = lateOrOverdue.filter((t) => t.status === "waiting").length;
    const large = lateOrOverdue.filter((t) => t.estimatedHours >= 16).length;

    const context: string[] = [];
    if (w.week.workloadPct >= settings.thresholdHigh) context.push(`their current workload is ${w.week.workloadPct}%`);
    if (waiting > 0) context.push(`${plural(waiting, "affected task")} ${waiting === 1 ? "is" : "are"} waiting on someone else`);
    if (w.overrunTasks > 0) context.push(`${plural(w.overrunTasks, "past task")} took over 25% longer than estimated`);
    if (large > 0) context.push(`${plural(large, "affected task")} ${large === 1 ? "is" : "are"} large (16h+)`);

    out.push({
      id: `deadline_pressure:${e.id}`,
      type: "deadline_pressure",
      severity: w.overdueTasks >= 4 || missed >= 6 ? "high" : "medium",
      title: `Deadlines are slipping on ${e.fullName}'s assignments`,
      summary:
        `${plural(missed, "task")} assigned to ${e.fullName} ${missed === 1 ? "is" : "are"} overdue or finished late in the last 60 days. ` +
        (context.length
          ? `Likely contributing factors: ${context.join("; ")}.`
          : "No single cause stands out in the data — worth a conversation about blockers and estimates.") +
        " This is a scheduling signal, not a performance judgment.",
      affected: [{ kind: "employee", id: e.id, name: e.fullName }],
      evidence: [
        `Overdue now: ${w.overdueTasks}`,
        `Finished late (60 days): ${w.lateCompletionsLast60} of ${w.completionsLast60}`,
        `Current workload: ${w.week.workloadPct}% of ${w.week.capacityHours}h available`,
        `Shared tasks among these: ${shared}`,
      ],
      nextSteps: [
        "Check whether deadlines were realistic given their workload when assigned",
        w.week.workloadPct >= settings.thresholdHigh
          ? "Move a lower-priority task to someone with capacity (see Smart Distribution)"
          : "Ask what is blocking progress and whether estimates need adjusting",
        "Re-confirm priorities so the most important work is finished first",
      ],
    });
  }

  // 2. Projects with many overdue tasks
  for (const p of analysis.projects) {
    if (p.health === "completed") continue;
    const ratio = p.activeTasks ? p.overdueTasks / p.activeTasks : 0;
    if (!(p.overdueTasks >= 3 || (p.overdueTasks >= 2 && ratio >= 0.3))) continue;
    const ptasks = tasks.filter((t) => t.projectId === p.projectId && isOverdue(t, today));
    const holders = new Map<string, number>();
    ptasks.forEach((t) => t.assigneeIds.forEach((id) => holders.set(id, (holders.get(id) ?? 0) + 1)));
    const top = [...holders.entries()].sort((a, b) => b[1] - a[1]);
    const unassigned = ptasks.filter((t) => t.assigneeIds.length === 0).length;
    const evidence = [
      `${p.overdueTasks} of ${p.activeTasks} open tasks are overdue (${Math.round(ratio * 100)}%)`,
      `Progress ${p.progressPct}%${p.expectedProgressPct !== null ? ` vs ${p.expectedProgressPct}% expected by now` : ""}`,
      `${p.remainingHours}h of estimated work remaining`,
    ];
    if (top.length) {
      evidence.push(
        `Overdue work is held by: ${top
          .slice(0, 4)
          .map(([id, c]) => `${name(id)} (${c}, ${empById.get(id)?.workload.week.workloadPct ?? 0}% workload)`)
          .join(", ")}`,
      );
    }
    if (unassigned) evidence.push(`${plural(unassigned, "overdue task")} ${unassigned === 1 ? "has" : "have"} no assignee`);
    const concentrated = top.length > 0 && top[0][1] / Math.max(p.overdueTasks, 1) >= 0.6 && p.overdueTasks >= 3;
    out.push({
      id: `project_overdue:${p.projectId}`,
      type: "project_overdue",
      severity: p.overdueTasks >= 6 || ratio >= 0.5 ? "critical" : "high",
      title: `"${p.name}" has a cluster of overdue tasks`,
      summary: concentrated
        ? `Most overdue work on this project sits with ${name(top[0][0])}, which points to a capacity or dependency bottleneck on one person rather than a project-wide problem.`
        : "Overdue work is spread across the project, which often indicates the timeline or scope needs revisiting.",
      affected: [
        { kind: "project", id: p.projectId, name: p.name },
        ...top.slice(0, 3).map(([id]) => ({ kind: "employee" as const, id, name: name(id) })),
      ],
      evidence,
      nextSteps: [
        "Re-prioritise the overdue tasks and agree new realistic dates",
        concentrated ? `Share ${name(top[0][0])}'s overdue work with teammates who have capacity` : "Review scope against the remaining time",
        unassigned ? "Assign owners to the unassigned overdue tasks" : "Check for blocked or waiting tasks holding the project back",
      ],
    });
  }

  // 3. Departments with unusually high workload
  const company = analysis.summary.companyWorkloadPct;
  for (const d of analysis.departments) {
    if (d.capacityHours <= 0 || d.employeeCount === 0) continue;
    const unusual = d.workloadPct >= settings.thresholdHigh || (d.workloadPct >= settings.thresholdHealthy && d.workloadPct >= company * 1.3 && analysis.departments.length > 1);
    if (!unusual) continue;
    out.push({
      id: `department_overload:${d.departmentId ?? "none"}`,
      type: "department_overload",
      severity: d.workloadPct >= settings.thresholdOverloaded ? "high" : "medium",
      title: `${d.name} is carrying ${d.workloadPct >= settings.thresholdOverloaded ? "more work than it has hours for" : "an unusually heavy load"}`,
      summary: `${d.name} is at ${d.workloadPct}% of its available hours this week, compared with ${company}% across the company.`,
      affected: [{ kind: "department", id: d.departmentId, name: d.name }],
      evidence: [
        `${d.demandHours}h of scheduled work vs ${d.capacityHours}h available (${plural(d.employeeCount, "person", "people")})`,
        `${d.overloadedCount} overloaded, ${d.highCount} approaching capacity`,
        `${d.activeTasks} open tasks, ${d.overdueTasks} overdue`,
      ],
      nextSteps: [
        "Look for work other departments could take on, or deadlines that can move",
        "Check whether incoming work for this department is being prioritised",
        "If this persists for several weeks, it may indicate a capacity gap worth planning for",
      ],
    });
  }

  // 4. Tasks repeatedly taking longer than estimated
  const tracked = tasks.filter(
    (t) => t.status === "completed" && t.actualHours !== null && t.estimatedHours > 0 && (t.completedAt?.slice(0, 10) ?? "") >= day90,
  );
  const groups = new Map<string, EngineTask[]>();
  for (const t of tracked) {
    const key = t.projectId ?? "__none__";
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  for (const [key, list] of groups) {
    if (list.length < 3) continue;
    const est = list.reduce((s, t) => s + t.estimatedHours, 0);
    const act = list.reduce((s, t) => s + (t.actualHours ?? 0), 0);
    const ratio = act / est;
    const over = list.filter((t) => (t.actualHours ?? 0) > t.estimatedHours * 1.25).length;
    if (ratio < 1.25 || over < 2) continue;
    const project = analysis.projects.find((p) => p.projectId === key);
    const label = project ? `"${project.name}"` : "tasks without a project";
    out.push({
      id: `estimate_overrun:${key}`,
      type: "estimate_overrun",
      severity: ratio >= 1.75 ? "high" : "medium",
      title: `Work on ${label} keeps taking longer than estimated`,
      summary: `Over the last 90 days, tracked tasks took ${Math.round((ratio - 1) * 100)}% longer than estimated on average. Workload figures for this work are likely understated.`,
      affected: [project ? { kind: "project", id: project.projectId, name: project.name } : { kind: "company", id: null, name: "Unassigned to a project" }],
      evidence: [
        `${act.toFixed(1)}h actual vs ${est.toFixed(1)}h estimated across ${plural(list.length, "completed task")}`,
        `${over} of ${list.length} ran more than 25% over`,
      ],
      nextSteps: [
        `Consider increasing similar estimates by ~${Math.round((ratio - 1) * 100)}%`,
        "Review whether scope is growing after tasks are assigned",
        "Break large tasks into smaller pieces that are easier to estimate",
      ],
    });
  }

  // 5. Too many simultaneous assignments
  for (const e of active) {
    const w = e.workload;
    if (w.activeTasks <= settings.maxConcurrentTasks && w.inProgressTasks <= Math.max(3, Math.ceil(settings.maxConcurrentTasks / 2))) continue;
    out.push({
      id: `too_many_assignments:${e.id}`,
      type: "too_many_assignments",
      severity: w.activeTasks >= settings.maxConcurrentTasks * 1.5 ? "high" : "medium",
      title: `${e.fullName} is juggling ${plural(w.activeTasks, "open task")}`,
      summary: `Switching between many simultaneous assignments slows everything down, even when total hours look manageable (${w.week.workloadPct}% this week).`,
      affected: [{ kind: "employee", id: e.id, name: e.fullName }],
      evidence: [
        `${w.activeTasks} open tasks (guideline: ${settings.maxConcurrentTasks})`,
        `${w.inProgressTasks} in progress at once`,
        `${w.remainingHours}h of assigned work outstanding`,
      ],
      nextSteps: [
        "Agree which 2–3 tasks matter most right now",
        "Pause or reassign lower-priority work until in-progress items are finished",
      ],
    });
  }

  // 6. Work waiting on another person
  const waitingTasks = tasks.filter((t) => t.status === "waiting");
  const byBlocker = new Map<string, EngineTask[]>();
  for (const t of waitingTasks) {
    if (t.waitingOnEmployeeId) byBlocker.set(t.waitingOnEmployeeId, [...(byBlocker.get(t.waitingOnEmployeeId) ?? []), t]);
  }
  for (const [blockerId, list] of byBlocker) {
    if (list.length < 2) continue;
    const blocker = empById.get(blockerId);
    const stale = list.filter((t) => toDay(today) - toDay(t.updatedAt.slice(0, 10)) >= 5).length;
    const people = new Set(list.flatMap((t) => t.assigneeIds));
    out.push({
      id: `waiting_dependency:${blockerId}`,
      type: "waiting_dependency",
      severity: list.length >= 5 || stale >= 3 ? "high" : "medium",
      title: `${plural(list.length, "task")} ${list.length === 1 ? "is" : "are"} waiting on ${blocker?.fullName ?? "one person"}`,
      summary: `${plural(people.size, "teammate")} can't move forward until ${blocker?.fullName ?? "this person"} responds.${blocker ? ` They are currently at ${blocker.workload.week.workloadPct}% workload, which may explain the delay.` : ""}`,
      affected: [
        { kind: "employee", id: blockerId, name: blocker?.fullName ?? "Unknown" },
        ...[...people].slice(0, 3).map((id) => ({ kind: "employee" as const, id, name: name(id) })),
      ],
      evidence: [
        `Waiting tasks: ${list.slice(0, 5).map((t) => `"${t.title}"`).join(", ")}${list.length > 5 ? "…" : ""}`,
        `${stale} waiting 5+ days without an update`,
      ],
      nextSteps: [
        `Check whether ${blocker?.fullName ?? "they"} has time set aside for these reviews/handoffs`,
        "Consider a backup reviewer or approver for this type of work",
      ],
    });
  }
  // Projects with lots of waiting work (unspecified blocker)
  for (const p of analysis.projects) {
    if (p.waitingTasks >= 3 && p.activeTasks > 0 && p.waitingTasks / p.activeTasks >= 0.3) {
      out.push({
        id: `waiting_project:${p.projectId}`,
        type: "waiting_dependency",
        severity: "medium",
        title: `"${p.name}" has a lot of work on hold`,
        summary: `${p.waitingTasks} of ${p.activeTasks} open tasks are marked as waiting. Work is being held up by dependencies rather than effort.`,
        affected: [{ kind: "project", id: p.projectId, name: p.name }],
        evidence: [`${p.waitingTasks} waiting tasks`, `${p.overdueTasks} overdue`],
        nextSteps: ["Identify what each waiting task needs and who owns it", "Record who each task is waiting on to pinpoint the bottleneck"],
      });
    }
  }

  // 7. Sustained overload from history
  const since = addDays(today, -14);
  const recent = snapshots.filter((s) => s.snapshotDate >= since);
  const byEmp = new Map<string, SnapshotRow[]>();
  recent.forEach((s) => byEmp.set(s.employeeId, [...(byEmp.get(s.employeeId) ?? []), s]));
  for (const [id, rows] of byEmp) {
    const e = empById.get(id);
    if (!e || e.status !== "active" || rows.length < 5) continue;
    const over = rows.filter((r) => r.workloadPct >= settings.thresholdOverloaded).length;
    if (over / rows.length < 0.7) continue;
    const avg = Math.round(rows.reduce((s, r) => s + r.workloadPct, 0) / rows.length);
    out.push({
      id: `sustained_overload:${id}`,
      type: "sustained_overload",
      severity: "high",
      title: `${e.fullName} has been overloaded for two weeks`,
      summary: `Workload was at or above ${settings.thresholdOverloaded}% on ${over} of ${rows.length} recorded days (average ${avg}%). Sustained overload is a burnout and quality risk.`,
      affected: [{ kind: "employee", id, name: e.fullName }],
      evidence: [`Average workload over the last 14 days: ${avg}%`, `Days overloaded: ${over} of ${rows.length}`],
      nextSteps: [
        "Redistribute upcoming work before assigning anything new",
        "Check whether this role consistently receives more work than one person's hours allow",
      ],
    });
  }

  // 8. Company-wide capacity gap
  const s = analysis.summary;
  const monthDemand = active.reduce((a, e) => a + e.workload.month.demandHours, 0);
  const monthCap = active.reduce((a, e) => a + e.workload.month.capacityHours, 0);
  const monthPct = monthCap > 0 ? Math.round((monthDemand / monthCap) * 100) : 0;
  if (s.activeEmployees >= 2 && s.companyWorkloadPct >= settings.thresholdHigh && monthPct >= settings.thresholdHigh) {
    out.push({
      id: "capacity_gap",
      type: "capacity_gap",
      severity: s.companyWorkloadPct >= settings.thresholdOverloaded ? "critical" : "high",
      title: "The team is close to full capacity",
      summary: `Scheduled work fills ${s.companyWorkloadPct}% of available hours this week and ${monthPct}% over the next 30 days. Rebalancing alone may not be enough.`,
      affected: [{ kind: "company", id: null, name: "Whole company" }],
      evidence: [
        `This week: ${s.totalDemandHours}h scheduled vs ${s.totalCapacityHours}h available`,
        `Next 30 days: ${Math.round(monthDemand)}h scheduled vs ${Math.round(monthCap)}h available`,
        `${s.overCapacity} overloaded, ${s.approachingCapacity} approaching capacity`,
      ],
      nextSteps: [
        "Defer or descope lower-priority work",
        "Review whether incoming work is being accepted faster than it can be completed",
        "If this persists, plan for additional capacity (new hires, contractors, or adjusted timelines)",
      ],
    });
  }

  // 9. Uneven distribution
  const over = active.filter((e) => e.workload.week.status === "overloaded");
  const free = active.filter((e) => e.workload.week.status === "low" && e.workload.week.availableHours >= 8);
  if (over.length > 0 && free.length > 0) {
    out.push({
      id: "uneven_distribution",
      type: "uneven_distribution",
      severity: over.length >= 3 ? "high" : "medium",
      title: "Work is unevenly distributed",
      summary: `${plural(over.length, "person is", "people are")} overloaded while ${plural(free.length, "person has", "people have")} meaningful spare capacity this week.`,
      affected: [...over, ...free].slice(0, 6).map((e) => ({ kind: "employee" as const, id: e.id, name: e.fullName })),
      evidence: [
        `Overloaded: ${over.map((e) => `${e.fullName} (${e.workload.week.workloadPct}%)`).join(", ")}`,
        `Available: ${free.map((e) => `${e.fullName} (${e.workload.week.availableHours}h free)`).join(", ")}`,
      ],
      nextSteps: ["Open Smart Distribution to review suggested reassignments", "Route new work to people with capacity first"],
    });
  }

  // 10. Unassigned work
  const unassigned = tasks.filter((t) => t.status !== "completed" && t.assigneeIds.length === 0);
  const unassignedOverdue = unassigned.filter((t) => isOverdue(t, today)).length;
  if (unassigned.length >= 3 || unassignedOverdue > 0) {
    out.push({
      id: "unassigned_work",
      type: "unassigned_work",
      severity: unassignedOverdue > 0 ? "high" : "low",
      title: `${plural(unassigned.length, "open task")} ${unassigned.length === 1 ? "has" : "have"} no owner`,
      summary: "Unassigned work doesn't show up in anyone's workload, so the team's real load is higher than reported.",
      affected: [{ kind: "company", id: null, name: "Unassigned tasks" }],
      evidence: [
        `${unassigned.reduce((a, t) => a + t.estimatedHours * (1 - t.progress / 100), 0).toFixed(1)}h of unassigned work`,
        `${unassignedOverdue} already overdue`,
      ],
      nextSteps: ["Assign owners using Smart Distribution suggestions"],
    });
  }

  return out.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
}
