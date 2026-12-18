import type { UrgencyLevel } from "@/lib/workload/urgency";

/** Static class names per urgency level (green → red) so Tailwind can see them. */
export const URGENCY_CLS: Record<UrgencyLevel, { bar: string; soft: string; ink: string; border: string; dot: string }> = {
  1: { bar: "bg-urg-1", soft: "bg-urg-1-soft", ink: "text-urg-1-ink", border: "border-l-urg-1", dot: "bg-urg-1" },
  2: { bar: "bg-urg-2", soft: "bg-urg-2-soft", ink: "text-urg-2-ink", border: "border-l-urg-2", dot: "bg-urg-2" },
  3: { bar: "bg-urg-3", soft: "bg-urg-3-soft", ink: "text-urg-3-ink", border: "border-l-urg-3", dot: "bg-urg-3" },
  4: { bar: "bg-urg-4", soft: "bg-urg-4-soft", ink: "text-urg-4-ink", border: "border-l-urg-4", dot: "bg-urg-4" },
  5: { bar: "bg-urg-5", soft: "bg-urg-5-soft", ink: "text-urg-5-ink", border: "border-l-urg-5", dot: "bg-urg-5" },
};
