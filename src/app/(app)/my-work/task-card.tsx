"use client";
import { useState, useTransition } from "react";
import { Check, Clock, FolderKanban, Hourglass, RotateCcw } from "lucide-react";
import Link from "@/components/workspace";
import { useToast } from "@/components/ui/toast";
import { PriorityBadge } from "@/components/workload/task-pills";
import { quickUpdateTask } from "@/lib/actions/tasks";
import { URGENCY_META, type UrgencyLevel } from "@/lib/workload/urgency";
import type { Priority, TaskStatus } from "@/lib/workload/engine";
import { cn, formatHours } from "@/lib/utils";
import { URGENCY_CLS } from "./urgency-styles";

export interface MyTask {
  id: string;
  title: string;
  status: TaskStatus;
  priority: Priority;
  progress: number;
  estimatedHours: number;
  remainingHours: number;
  dueLabel: string | null;
  project: { name: string; color: string } | null;
  level: UrgencyLevel;
  reasons: string[];
  expectedProgress: number | null;
  hoursPerDayNeeded: number | null;
  shared: number; // number of assignees
}

const STATUS_OPTIONS: { value: TaskStatus; label: string }[] = [
  { value: "not_started", label: "Not started" },
  { value: "in_progress", label: "In progress" },
  { value: "waiting", label: "Waiting on someone" },
];

export function MyTaskCard({ task }: { task: MyTask }) {
  const [progress, setProgress] = useState(task.progress);
  const [status, setStatus] = useState<TaskStatus>(task.status);
  const [pending, start] = useTransition();
  const { toast } = useToast();
  const c = URGENCY_CLS[task.level];
  const meta = URGENCY_META[task.level];

  function save(next: { status: TaskStatus; progress: number }, message?: string) {
    const prev = { status, progress };
    setStatus(next.status);
    setProgress(next.status === "completed" ? 100 : next.progress);
    start(async () => {
      const res = await quickUpdateTask(task.id, next);
      if (!res.ok) {
        setStatus(prev.status);
        setProgress(prev.progress);
        toast("error", res.error);
      } else if (message) toast("success", message);
    });
  }

  const done = status === "completed";

  return (
    <li data-tour="task-card" className={cn("rounded-xl border border-border border-l-4 bg-surface p-4 shadow-card transition-opacity", c.border, done && "opacity-60", pending && "opacity-80")}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0 flex-1">
          <Link href={`/tasks/${task.id}`} className={cn("text-[15px] font-semibold text-fg hover:text-primary", done && "line-through")}>
            {task.title}
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold", c.soft, c.ink)}>
              <span aria-hidden="true">{meta.icon}</span>
              {meta.label}
            </span>
            {task.dueLabel && (
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                {task.dueLabel}
              </span>
            )}
            <PriorityBadge priority={task.priority} />
            {task.project && (
              <span className="inline-flex items-center gap-1">
                <FolderKanban className="h-3.5 w-3.5" aria-hidden="true" style={{ color: task.project.color }} />
                {task.project.name}
              </span>
            )}
            {status === "waiting" && (
              <span className="inline-flex items-center gap-1 text-accent">
                <Hourglass className="h-3.5 w-3.5" aria-hidden="true" /> Waiting
              </span>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 [&>select]:flex-1 sm:[&>select]:flex-none">
          {!done && (
            <select
              data-tour="task-status"
              aria-label="Status"
              value={status}
              disabled={pending}
              onChange={(e) => save({ status: e.target.value as TaskStatus, progress })}
              className="h-8 rounded-lg border border-border bg-surface px-2 text-xs text-fg"
            >
              {STATUS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          )}
          {done ? (
            <button
              onClick={() => save({ status: "in_progress", progress: 90 }, "Task reopened")}
              disabled={pending}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs font-medium text-muted hover:bg-surface-3 hover:text-fg"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reopen
            </button>
          ) : (
            <button
              data-tour="mark-done"
              onClick={() => save({ status: "completed", progress: 100 }, "Nice work, task completed")}
              disabled={pending}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-st-low-soft px-2.5 text-xs font-semibold text-st-low-ink hover:brightness-95"
            >
              <Check className="h-3.5 w-3.5" /> Mark done
            </button>
          )}
        </div>
      </div>

      <div className="mt-3">
        <div className="mb-1 flex items-end justify-between gap-3 text-xs">
          <span className="shrink-0 whitespace-nowrap font-medium text-fg">{progress}% done</span>
          <span className="text-right text-muted">
            {done
              ? `${formatHours(task.estimatedHours)} estimated`
              : `${formatHours(task.remainingHours)} left${task.shared > 1 ? " (your share)" : ""}${task.hoursPerDayNeeded ? ` · ~${formatHours(task.hoursPerDayNeeded)}/day to finish on time` : ""}`}
          </span>
        </div>
        <div
          className="relative h-2.5 rounded-full bg-surface-3"
          role="progressbar"
          aria-valuenow={progress}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`${task.title}: ${progress}% done`}
        >
          <div className={cn("h-full rounded-full transition-[width] duration-300", done ? "bg-st-low" : c.bar)} style={{ width: `${Math.max(progress, 2)}%` }} />
          {!done && task.expectedProgress !== null && task.expectedProgress > 0 && task.expectedProgress < 100 && (
            <div
              className="absolute -top-1 h-[18px] w-0.5 rounded bg-fg/60"
              style={{ left: `calc(${task.expectedProgress}% - 1px)` }}
              title={`About ${task.expectedProgress}% would be on pace for the deadline`}
            />
          )}
        </div>
        {!done && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5" data-tour="progress-buttons">
            <span className="mr-1 text-xs text-muted">Update progress:</span>
            {[25, 50, 75].map((p) => (
              <button
                key={p}
                disabled={pending}
                onClick={() => save({ status: status === "not_started" ? "in_progress" : status, progress: p }, `Progress set to ${p}%`)}
                className={cn(
                  "h-7 rounded-md border px-2 text-xs font-medium",
                  progress === p ? "border-primary bg-primary/10 text-primary" : "border-border text-muted hover:bg-surface-3 hover:text-fg",
                )}
              >
                {p}%
              </button>
            ))}
            {task.reasons.length > 0 && (
              <span className="ml-auto text-xs text-subtle">{task.reasons.join(" · ")}</span>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
