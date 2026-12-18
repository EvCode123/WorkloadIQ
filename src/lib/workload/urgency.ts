/**
 * Task urgency for the "My work" page: combines how soon a task is due, its
 * priority, and whether progress is keeping pace, into five levels from
 * "Plenty of time" (green) to "Act now" (red). Pure and deterministic.
 */
import type { EngineTask } from "./engine";
import { countWorkingDays, daysBetween, toDay, type ISODate } from "./dates";

export type UrgencyLevel = 1 | 2 | 3 | 4 | 5;

export const URGENCY_META: Record<UrgencyLevel, { label: string; description: string; icon: string }> = {
  5: { label: "Act now", description: "Overdue, due today, or urgent and due within a week", icon: "‼" },
  4: { label: "Due soon", description: "Due in the next few days or high priority", icon: "!" },
  3: { label: "Coming up", description: "Due within about a week, or urgent but not yet close", icon: "◆" },
  2: { label: "On track", description: "Due in the next couple of weeks", icon: "◇" },
  1: { label: "Plenty of time", description: "Due later, low priority, or no deadline", icon: "○" },
};

export interface TaskUrgency {
  score: number;
  level: UrgencyLevel;
  reasons: string[];
  /** Calendar days until the deadline (negative = overdue), or null without one. */
  daysLeft: number | null;
  /** Working days from today to the deadline, inclusive (0 when overdue). */
  workingDaysLeft: number | null;
  /** Progress (%) you'd expect by now if the work were spread evenly, or null. */
  expectedProgress: number | null;
  /** Hours per working day needed to finish this task on time, or null. */
  hoursPerDayNeeded: number | null;
}

const PRIORITY_POINTS = { urgent: 45, high: 20, medium: 0, low: -10 } as const;

function dueText(days: number): string {
  if (days < -1) return `Overdue by ${-days} days`;
  if (days === -1) return "Overdue by 1 day";
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  return `Due in ${days} days`;
}

export function taskUrgency(
  task: Pick<EngineTask, "priority" | "dueDate" | "startDate" | "createdAt" | "progress" | "estimatedHours" | "status">,
  today: ISODate,
  workingDays: number[],
  /** This person's share of the remaining hours (defaults to all of it). */
  remainingHours = task.estimatedHours * (1 - task.progress / 100),
): TaskUrgency {
  const wd = new Set(workingDays);
  const reasons: string[] = [];
  let score: number;
  let daysLeft: number | null = null;
  let workingDaysLeft: number | null = null;
  let expectedProgress: number | null = null;
  let hoursPerDayNeeded: number | null = null;

  if (task.dueDate) {
    daysLeft = daysBetween(today, task.dueDate);
    workingDaysLeft = daysLeft < 0 ? 0 : countWorkingDays(toDay(today), toDay(task.dueDate), wd);
    score = daysLeft < 0 ? 100 : daysLeft === 0 ? 90 : daysLeft === 1 ? 80 : daysLeft <= 3 ? 65 : daysLeft <= 7 ? 45 : daysLeft <= 14 ? 25 : 10;
    reasons.push(dueText(daysLeft));

    // Is progress keeping pace with the time that has passed?
    const start = task.startDate ?? task.createdAt.slice(0, 10);
    if (daysLeft >= 0 && start <= today && start < task.dueDate) {
      const total = countWorkingDays(toDay(start), toDay(task.dueDate), wd);
      // Working days already behind us (up to yesterday).
      const elapsed = countWorkingDays(toDay(start), toDay(today) - 1, wd);
      if (total > 0) expectedProgress = Math.round(Math.min(Math.max(elapsed / total, 0), 1) * 100);
      if (expectedProgress !== null && task.status !== "completed" && expectedProgress >= 30 && expectedProgress - task.progress >= 25) {
        score += 20;
        reasons.push(`Behind pace (${task.progress}% done, ~${expectedProgress}% expected)`);
      }
    }
    if (remainingHours > 0 && workingDaysLeft > 0) hoursPerDayNeeded = Math.round((remainingHours / workingDaysLeft) * 10) / 10;
  } else {
    score = 10;
    reasons.push("No deadline");
  }

  score += PRIORITY_POINTS[task.priority];
  if (task.priority === "urgent") reasons.push("Urgent priority");
  else if (task.priority === "high") reasons.push("High priority");

  if (task.status === "completed") score = 0;
  score = Math.max(0, Math.min(score, 150));
  const level: UrgencyLevel = score >= 90 ? 5 : score >= 65 ? 4 : score >= 40 ? 3 : score >= 20 ? 2 : 1;
  return { score, level, reasons, daysLeft, workingDaysLeft, expectedProgress, hoursPerDayNeeded };
}
