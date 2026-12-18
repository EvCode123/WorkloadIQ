import type { WorkloadStatus } from "@/lib/workload/engine";
import { cn, formatPct } from "@/lib/utils";

export const STATUS_META: Record<WorkloadStatus, { label: string; short: string; bar: string; soft: string; ink: string; description: string }> = {
  low: {
    label: "Available",
    short: "Low",
    bar: "bg-st-low",
    soft: "bg-st-low-soft",
    ink: "text-st-low-ink",
    description: "Has available capacity",
  },
  healthy: {
    label: "Healthy",
    short: "Healthy",
    bar: "bg-st-healthy",
    soft: "bg-st-healthy-soft",
    ink: "text-st-healthy-ink",
    description: "Normal, sustainable workload",
  },
  high: {
    label: "Near capacity",
    short: "High",
    bar: "bg-st-high",
    soft: "bg-st-high-soft",
    ink: "text-st-high-ink",
    description: "Approaching capacity",
  },
  overloaded: {
    label: "Overloaded",
    short: "Over",
    bar: "bg-st-over",
    soft: "bg-st-over-soft",
    ink: "text-st-over-ink",
    description: "More work than available hours",
  },
};

const ICONS: Record<WorkloadStatus, string> = { low: "○", healthy: "◐", high: "◕", overloaded: "●" };

export function WorkloadBadge({ status, className }: { status: WorkloadStatus; className?: string }) {
  const m = STATUS_META[status];
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium", m.soft, m.ink, className)}>
      <span aria-hidden="true" className="text-[10px] leading-none">{ICONS[status]}</span>
      {m.label}
    </span>
  );
}

export function WorkloadBar({
  pct,
  status,
  thresholdOverloaded = 100,
  showLabel = true,
  className,
}: {
  pct: number;
  status: WorkloadStatus;
  thresholdOverloaded?: number;
  showLabel?: boolean;
  className?: string;
}) {
  const scaleMax = Math.max(thresholdOverloaded * 1.25, 125);
  const width = Math.min(pct / scaleMax, 1) * 100;
  const marker = (thresholdOverloaded / scaleMax) * 100;
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <div
        className="relative h-2 min-w-[72px] flex-1 overflow-hidden rounded-full bg-surface-3"
        role="meter"
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={Math.round(scaleMax)}
        aria-label="Workload"
      >
        <div className={cn("h-full rounded-full transition-[width] duration-700 ease-out", STATUS_META[status].bar)} style={{ width: `${width}%` }} />
        <div className="absolute inset-y-0 w-px bg-fg/30" style={{ left: `${marker}%` }} title={`${thresholdOverloaded}% capacity`} />
      </div>
      {showLabel && <span className={cn("w-12 text-right text-sm font-semibold tabular", STATUS_META[status].ink)}>{formatPct(pct)}</span>}
    </div>
  );
}

export function StatusLegend({ thresholds }: { thresholds: { healthy: number; high: number; overloaded: number } }) {
  const items: [WorkloadStatus, string][] = [
    ["low", `< ${thresholds.healthy}%`],
    ["healthy", `${thresholds.healthy}–${thresholds.high - 1}%`],
    ["high", `${thresholds.high}–${thresholds.overloaded - 1}%`],
    ["overloaded", `${thresholds.overloaded}%+`],
  ];
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted">
      {items.map(([s, range]) => (
        <span key={s} className="inline-flex items-center gap-1.5">
          <span className={cn("h-2 w-2 rounded-full", STATUS_META[s].bar)} />
          <span className="font-medium text-fg">{STATUS_META[s].label}</span>
          <span>{range}</span>
        </span>
      ))}
    </div>
  );
}
