import { test } from "node:test";
import assert from "node:assert/strict";
import { taskUrgency } from "./urgency";
import { addDays } from "./dates";

const TODAY = "2026-12-14"; // Monday
const WD = [1, 2, 3, 4, 5];
const base = { priority: "medium" as const, startDate: null, createdAt: `${TODAY}T09:00:00Z`, progress: 0, estimatedHours: 8, status: "not_started" as const };

test("overdue and urgent-and-close tasks are red", () => {
  assert.equal(taskUrgency({ ...base, priority: "low", dueDate: addDays(TODAY, -2) }, TODAY, WD).level, 5);
  assert.equal(taskUrgency({ ...base, priority: "urgent", dueDate: addDays(TODAY, 6) }, TODAY, WD).level, 5);
  assert.equal(taskUrgency({ ...base, dueDate: TODAY }, TODAY, WD).level, 5);
});

test("far-off, non-urgent tasks are green; levels in between", () => {
  assert.equal(taskUrgency({ ...base, dueDate: addDays(TODAY, 30) }, TODAY, WD).level, 1);
  assert.equal(taskUrgency({ ...base, dueDate: null }, TODAY, WD).level, 1);
  assert.equal(taskUrgency({ ...base, dueDate: addDays(TODAY, 10) }, TODAY, WD).level, 2);
  assert.equal(taskUrgency({ ...base, dueDate: addDays(TODAY, 5) }, TODAY, WD).level, 3);
  assert.equal(taskUrgency({ ...base, dueDate: addDays(TODAY, 2) }, TODAY, WD).level, 4);
  assert.equal(taskUrgency({ ...base, priority: "urgent", dueDate: null }, TODAY, WD).level, 3);
});

test("falling behind pace raises urgency and says why", () => {
  // Started two weeks ago, due in 4 days, only 10% done.
  const u = taskUrgency({ ...base, startDate: addDays(TODAY, -14), progress: 10, dueDate: addDays(TODAY, 4) }, TODAY, WD);
  assert.ok(u.expectedProgress! >= 60);
  assert.ok(u.reasons.some((r) => r.startsWith("Behind pace")));
  assert.equal(u.level, 4);
});

test("hours per day needed uses remaining working days", () => {
  // 10h left, due Friday -> 5 working days -> 2h/day.
  const u = taskUrgency({ ...base, estimatedHours: 10, dueDate: addDays(TODAY, 4) }, TODAY, WD);
  assert.equal(u.hoursPerDayNeeded, 2);
});
