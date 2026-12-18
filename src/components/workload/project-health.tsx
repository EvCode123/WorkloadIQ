import type { ScheduleHealth } from "@/lib/workload/engine";
import { Badge } from "@/components/ui/badge";

export const HEALTH_META: Record<ScheduleHealth, { label: string; tone: "green" | "blue" | "orange" | "red" | "neutral"; icon: string }> = {
  on_track: { label: "On track", tone: "green", icon: "✓" },
  at_risk: { label: "At risk", tone: "orange", icon: "!" },
  behind: { label: "Behind", tone: "red", icon: "!!" },
  completed: { label: "Completed", tone: "blue", icon: "✓" },
  no_deadline: { label: "No target date", tone: "neutral", icon: "–" },
};

export const HEALTH_EXPLAINER =
  "Behind: has overdue tasks, or is past its target date with work remaining. At risk: progress is more than 15 points behind where the dates say it should be. On track: everything else with a target date.";

export function HealthBadge({ health }: { health: ScheduleHealth }) {
  const m = HEALTH_META[health];
  return (
    <Badge tone={m.tone}>
      <span aria-hidden="true">{m.icon}</span> {m.label}
    </Badge>
  );
}
