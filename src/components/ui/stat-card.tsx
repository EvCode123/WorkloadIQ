import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { InfoTip } from "./tooltip";

export function StatCard({
  label,
  value,
  icon: Icon,
  hint,
  tip,
  tone = "default",
  className,
}: {
  label: string;
  value: ReactNode;
  icon: LucideIcon;
  hint?: ReactNode;
  tip?: string;
  tone?: "default" | "green" | "blue" | "orange" | "red";
  className?: string;
}) {
  const iconTone = {
    default: "bg-primary-soft text-primary",
    green: "bg-st-low-soft text-st-low-ink",
    blue: "bg-st-healthy-soft text-st-healthy-ink",
    orange: "bg-st-high-soft text-st-high-ink",
    red: "bg-st-over-soft text-st-over-ink",
  }[tone];
  return (
    <div className={cn("group rounded-2xl border border-border bg-surface p-4 shadow-card transition-shadow hover:shadow-pop", className)}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[13px] font-medium text-muted">
          {label}
          {tip && <InfoTip text={tip} />}
        </div>
        <span className={cn("flex h-8 w-8 items-center justify-center rounded-lg", iconTone)}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <div className="mt-2 text-[26px] font-semibold leading-none tracking-tight text-fg tabular">{value}</div>
      {hint && <div className="mt-2 text-xs text-muted">{hint}</div>}
    </div>
  );
}
