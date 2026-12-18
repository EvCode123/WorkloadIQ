import type { DisplayStatus, Priority } from "@/lib/workload/engine";
import { cn } from "@/lib/utils";
import { AlertTriangle, ArrowDown, ArrowUp, ChevronsUp, Minus } from "lucide-react";

export const STATUS_LABEL: Record<DisplayStatus, string> = {
  not_started: "Not Started",
  in_progress: "In Progress",
  waiting: "Waiting",
  completed: "Completed",
  overdue: "Overdue",
};

const STATUS_CLS: Record<DisplayStatus, string> = {
  not_started: "bg-surface-3 text-muted",
  in_progress: "bg-st-healthy-soft text-st-healthy-ink",
  waiting: "bg-[color-mix(in_oklab,var(--accent)_14%,transparent)] text-accent",
  completed: "bg-st-low-soft text-st-low-ink",
  overdue: "bg-st-over-soft text-st-over-ink",
};

export function TaskStatusPill({ status, className }: { status: DisplayStatus; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium", STATUS_CLS[status], className)}>
      {status === "overdue" && <AlertTriangle className="h-3 w-3" />}
      {STATUS_LABEL[status]}
    </span>
  );
}

export const PRIORITY_LABEL: Record<Priority, string> = { low: "Low", medium: "Medium", high: "High", urgent: "Urgent" };

export function PriorityBadge({ priority }: { priority: Priority }) {
  const Icon = { low: ArrowDown, medium: Minus, high: ArrowUp, urgent: ChevronsUp }[priority];
  const cls = { low: "text-subtle", medium: "text-muted", high: "text-st-high-ink", urgent: "text-st-over-ink" }[priority];
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs font-medium", cls)}>
      <Icon className="h-3.5 w-3.5" />
      {PRIORITY_LABEL[priority]}
    </span>
  );
}
