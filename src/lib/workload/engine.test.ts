import { test } from "node:test";
import assert from "node:assert/strict";
import {
  analyzeCompany,
  analyzeEmployee,
  DEFAULT_SETTINGS,
  displayStatus,
  hoursInWindow,
  type EngineEmployee,
  type EngineTask,
} from "./engine";
import { addDays } from "./dates";

const TODAY = "2026-12-14"; // a Monday

function emp(id: string, weeklyHours = 40, extra: Partial<EngineEmployee> = {}): EngineEmployee {
  return { id, fullName: id, jobTitle: null, departmentId: null, weeklyHours, status: "active", ...extra };
}

let n = 0;
function task(extra: Partial<EngineTask>): EngineTask {
  n++;
  return {
    id: `t${n}`,
    title: `Task ${n}`,
    status: "not_started",
    priority: "medium",
    estimatedHours: 0,
    actualHours: null,
    progress: 0,
    startDate: null,
    dueDate: addDays(TODAY, 4), // Friday this week
    projectId: null,
    assigneeIds: [],
    completedAt: null,
    createdAt: "2026-12-01T00:00:00Z",
    waitingOnEmployeeId: null,
    updatedAt: "2026-12-10T00:00:00Z",
    ...extra,
  };
}

test("spec example: 36h of work on 40h of availability is 90% (High)", () => {
  const w = analyzeEmployee(emp("a"), [task({ estimatedHours: 36, assigneeIds: ["a"] })], [], TODAY, DEFAULT_SETTINGS);
  assert.equal(w.week.capacityHours, 40);
  assert.equal(w.week.demandHours, 36);
  assert.equal(w.week.workloadPct, 90);
  assert.equal(w.week.status, "high");
  assert.equal(w.week.availableHours, 4);
});

test("different weekly hours change the percentage for the same work", () => {
  const t = (id: string) => task({ estimatedHours: 18, assigneeIds: [id] });
  const a = analyzeEmployee(emp("a", 40), [t("a")], [], TODAY, DEFAULT_SETTINGS);
  const b = analyzeEmployee(emp("b", 30), [t("b")], [], TODAY, DEFAULT_SETTINGS);
  const c = analyzeEmployee(emp("c", 20), [t("c")], [], TODAY, DEFAULT_SETTINGS);
  assert.equal(a.week.workloadPct, 45);
  assert.equal(a.week.status, "low");
  assert.equal(b.week.workloadPct, 60);
  assert.equal(b.week.status, "healthy");
  assert.equal(c.week.workloadPct, 90);
  assert.equal(c.week.status, "high");
});

test("completed tasks never count as remaining workload", () => {
  const w = analyzeEmployee(
    emp("a"),
    [
      task({ estimatedHours: 30, assigneeIds: ["a"], status: "completed", completedAt: "2026-12-12T10:00:00Z" }),
      task({ estimatedHours: 10, assigneeIds: ["a"] }),
    ],
    [],
    TODAY,
    DEFAULT_SETTINGS,
  );
  assert.equal(w.week.demandHours, 10);
  assert.equal(w.remainingHours, 10);
  assert.equal(w.completedTasks, 1);
  assert.equal(w.activeTasks, 1);
});

test("progress reduces remaining work", () => {
  const w = analyzeEmployee(emp("a"), [task({ estimatedHours: 20, progress: 75, assigneeIds: ["a"] })], [], TODAY, DEFAULT_SETTINGS);
  assert.equal(w.remainingHours, 5);
  assert.equal(w.week.demandHours, 5);
});

test("shared tasks are split evenly between assignees", () => {
  const t = task({ estimatedHours: 20, assigneeIds: ["a", "b"] });
  const a = analyzeEmployee(emp("a"), [t], [], TODAY, DEFAULT_SETTINGS);
  assert.equal(a.week.demandHours, 10);
});

test("work due later is spread over working days until the deadline", () => {
  // Due in 4 weeks (Friday): 20 working days from today inclusive; 5 fall in the next 7 days.
  const t = task({ estimatedHours: 40, dueDate: addDays(TODAY, 25), assigneeIds: ["a"] });
  const w = analyzeEmployee(emp("a"), [t], [], TODAY, DEFAULT_SETTINGS);
  assert.equal(w.week.demandHours, 10);
  assert.equal(w.month.demandHours, 40);
  assert.equal(w.remainingHours, 40);
});

test("overdue work counts in full right now and is flagged", () => {
  const t = task({ estimatedHours: 12, dueDate: addDays(TODAY, -3), assigneeIds: ["a"] });
  const w = analyzeEmployee(emp("a"), [t], [], TODAY, DEFAULT_SETTINGS);
  assert.equal(w.week.demandHours, 12);
  assert.equal(w.overdueTasks, 1);
  assert.equal(displayStatus(t, TODAY), "overdue");
});

test("future start dates push work out of the current window", () => {
  const t = task({ estimatedHours: 10, startDate: addDays(TODAY, 14), dueDate: addDays(TODAY, 18), assigneeIds: ["a"] });
  const w = analyzeEmployee(emp("a"), [t], [], TODAY, DEFAULT_SETTINGS);
  assert.equal(w.week.demandHours, 0);
  assert.equal(w.month.demandHours, 10);
});

test("tasks without deadlines are spread over the configured horizon", () => {
  const t = task({ estimatedHours: 20, dueDate: null, assigneeIds: ["a"] });
  assert.equal(hoursInWindow(t, 20, { start: TODAY, end: addDays(TODAY, 6) }, TODAY, DEFAULT_SETTINGS), 10);
});

test("time off reduces available capacity", () => {
  const w = analyzeEmployee(
    emp("a"),
    [task({ estimatedHours: 16, assigneeIds: ["a"] })],
    [{ employeeId: "a", startDate: addDays(TODAY, 1), endDate: addDays(TODAY, 3) }],
    TODAY,
    DEFAULT_SETTINGS,
  );
  assert.equal(w.week.capacityHours, 16);
  assert.equal(w.week.workloadPct, 100);
  assert.equal(w.week.status, "overloaded");
});

test("custom thresholds change the category", () => {
  const settings = { ...DEFAULT_SETTINGS, thresholdHigh: 95, thresholdOverloaded: 110 };
  const w = analyzeEmployee(emp("a"), [task({ estimatedHours: 36, assigneeIds: ["a"] })], [], TODAY, settings);
  assert.equal(w.week.status, "healthy");
});

test("company summary, departments and projects aggregate real data", () => {
  const today = TODAY;
  const result = analyzeCompany({
    today,
    settings: DEFAULT_SETTINGS,
    employees: [emp("a", 40, { departmentId: "d1" }), emp("b", 20, { departmentId: "d1" }), emp("c", 40, { status: "inactive" })],
    departments: [{ id: "d1", name: "Ops", color: "#000000" }],
    projects: [{ id: "p1", name: "P", color: "#000000", status: "active", startDate: null, dueDate: null, departmentId: null, createdAt: "2026-12-01T00:00:00Z" }],
    timeOff: [],
    tasks: [
      task({ estimatedHours: 44, assigneeIds: ["a"], projectId: "p1" }),
      task({ estimatedHours: 5, assigneeIds: ["b"], projectId: "p1", dueDate: addDays(today, -1) }),
      task({ estimatedHours: 8, assigneeIds: [], projectId: "p1", status: "completed", completedAt: "2026-12-10T00:00:00Z", actualHours: 12 }),
    ],
  });
  assert.equal(result.summary.totalEmployees, 3);
  assert.equal(result.summary.activeEmployees, 2);
  assert.equal(result.summary.activeTasks, 2);
  assert.equal(result.summary.completedTasks, 1);
  assert.equal(result.summary.overdueTasks, 1);
  assert.equal(result.summary.overCapacity, 1); // a: 44/40 = 110%
  assert.equal(result.summary.averageWorkloadPct, 68); // (110 + 25) / 2
  assert.equal(result.departments[0].workloadPct, 82); // 49 / 60
  const p = result.projects[0];
  assert.equal(p.health, "behind");
  assert.equal(p.overdueTasks, 1);
  assert.equal(p.actualHours, 12);
  assert.equal(p.estimatedOfTracked, 8);
});

test("multi-week tasks are spread across the weeks up to the deadline", () => {
  // 40h due in four weeks (Fri of week 4) = 20 working days -> ~10h per week.
  const t = task({ estimatedHours: 40, dueDate: addDays(TODAY, 25), assigneeIds: ["a"] });
  const w = analyzeEmployee(emp("a"), [t], [], TODAY, DEFAULT_SETTINGS);
  assert.equal(w.week.demandHours, 10);
});

test("work is spread around the assignee's time off", () => {
  // 40h over 4 working weeks, but the person is away all of week 2:
  // the 40h fall on the 15 days they are in -> ~13.3h this week.
  const t = task({ estimatedHours: 40, dueDate: addDays(TODAY, 25), assigneeIds: ["a"] });
  const off = [{ employeeId: "a", startDate: addDays(TODAY, 7), endDate: addDays(TODAY, 13) }];
  const w = analyzeEmployee(emp("a"), [t], off, TODAY, DEFAULT_SETTINGS);
  assert.equal(w.week.demandHours, 13.3);
  // Away for the entire span: the work still counts rather than disappearing.
  const all = [{ employeeId: "a", startDate: TODAY, endDate: addDays(TODAY, 30) }];
  const w2 = analyzeEmployee(emp("a"), [t], all, TODAY, DEFAULT_SETTINGS);
  assert.equal(w2.week.demandHours, 10);
});

test("someone in several departments counts in each, but once in company totals", () => {
  const result = analyzeCompany({
    employees: [emp("cofounder", 40, { departmentId: "exec", departmentIds: ["exec", "finance"] }), emp("analyst", 40, { departmentId: "finance" })],
    tasks: [task({ estimatedHours: 20, assigneeIds: ["cofounder"] }), task({ estimatedHours: 10, assigneeIds: ["analyst"] })],
    timeOff: [],
    departments: [
      { id: "exec", name: "Executive", color: "#000000" },
      { id: "finance", name: "Finance", color: "#111111" },
    ],
    projects: [],
    settings: DEFAULT_SETTINGS,
    today: TODAY,
  });
  const exec = result.departments.find((d) => d.departmentId === "exec")!;
  const finance = result.departments.find((d) => d.departmentId === "finance")!;
  assert.equal(exec.employeeCount, 1);
  assert.equal(finance.employeeCount, 2);
  assert.equal(finance.demandHours, 30);
  assert.equal(finance.activeTasks, 2);
  assert.equal(result.summary.activeEmployees, 2);
  assert.equal(result.summary.totalDemandHours, 30);
});
