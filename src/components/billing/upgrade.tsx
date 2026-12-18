import Link from "@/components/workspace";
import { Lock, Sparkles } from "lucide-react";
import { FEATURE_LABELS, minimumPlanFor, type Feature } from "@/lib/plans";
import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

const FEATURE_PITCH: Partial<Record<Feature, string>> = {
  ai_assistant: "Ask questions about your team's workload in plain language and get recommendations grounded in your real data.",
  smart_distribution: "Get ranked suggestions for who should take each task — based on capacity, skills, department and deadlines.",
  bottlenecks: "Automatically detect overdue clusters, overloaded departments, estimate overruns and work waiting on others.",
  reports_advanced: "Unlock project performance, estimate accuracy, workload trends and capacity reports.",
  workload_history: "Track how each person's workload changes over time.",
  custom_thresholds: "Tune workload categories and working days to match how your business operates.",
  csv_export: "Export any report as CSV.",
  audit_log: "Full history of who changed what across your workspace.",
  manager_scopes: "Limit managers to the departments they're responsible for.",
};

/** Full-page lock screen for a feature not in the current plan. */
export function UpgradeGate({ feature, isOwner }: { feature: Feature; isOwner: boolean }) {
  const plan = minimumPlanFor(feature);
  return (
    <Card className="mx-auto max-w-xl overflow-hidden text-center">
      <div className="bg-gradient-to-br from-primary-soft to-transparent px-8 pb-6 pt-10">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary text-white shadow-sm">
          <Sparkles className="h-5 w-5" />
        </div>
        <h2 className="text-lg font-semibold">{FEATURE_LABELS[feature]} is available on {plan.name}</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-muted">{FEATURE_PITCH[feature]}</p>
      </div>
      <div className="px-8 pb-8">
        {isOwner ? (
          <Link href="/billing" className={buttonClasses("primary", "lg")}>
            Upgrade to {plan.name} · ${plan.priceMonthly}/mo
          </Link>
        ) : (
          <p className="text-sm text-muted">Ask your workspace owner to upgrade to {plan.name}.</p>
        )}
      </div>
    </Card>
  );
}

export function UpgradeInline({ feature }: { feature: Feature }) {
  const plan = minimumPlanFor(feature);
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border-strong px-6 py-10 text-center">
      <Lock className="h-5 w-5 text-subtle" />
      <p className="text-sm font-medium">{FEATURE_LABELS[feature]} requires the {plan.name} plan</p>
      <p className="max-w-xs text-xs text-muted">{FEATURE_PITCH[feature]}</p>
      <Link href="/billing" className="mt-1 text-[13px] font-medium text-primary hover:underline">See plans →</Link>
    </div>
  );
}
