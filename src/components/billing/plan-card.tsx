import type { ReactNode } from "react";
import { Check } from "lucide-react";
import type { Plan } from "@/lib/plans";
import { cn } from "@/lib/utils";

export function PlanCard({ plan, highlight, badge, action }: { plan: Plan; highlight?: boolean; badge?: ReactNode; action?: ReactNode }) {
  return (
    <div
      className={cn(
        "relative flex flex-col rounded-2xl border bg-surface p-5 shadow-card",
        highlight ? "border-primary ring-1 ring-primary" : "border-border",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-fg">{plan.name}</h3>
        {badge}
      </div>
      <p className="mt-1 min-h-10 text-sm text-muted">{plan.tagline}</p>
      <p className="mt-4">
        <span className="text-3xl font-semibold tracking-tight text-fg">${plan.priceMonthly}</span>
        <span className="text-sm text-muted"> / month</span>
      </p>
      <ul className="mt-5 flex-1 space-y-2 text-sm">
        {plan.highlights.map((h) => (
          <li key={h} className="flex gap-2 text-fg">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> {h}
          </li>
        ))}
      </ul>
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}
