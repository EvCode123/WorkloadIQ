import type { Metadata } from "next";
import Link from "@/components/workspace";
import { Scale, ShieldCheck } from "lucide-react";
import { requireManager, hasFeature } from "@/lib/data/context";
import { loadCompanyData, distributionContext, taskDepartmentMap } from "@/lib/data/company-data";
import { buildTaskFormOptions } from "@/lib/data/rows";
import { suggestRebalancing } from "@/lib/workload/distribution";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { UpgradeGate } from "@/components/billing/upgrade";
import { WorkloadBadge } from "@/components/workload/workload-badge";
import { Avatar } from "@/components/ui/avatar";
import { NewTaskButton } from "@/components/forms/task-buttons";
import { formatHours } from "@/lib/utils";
import { RebalanceList } from "./rebalance-list";

export const metadata: Metadata = { title: "Smart Distribution" };

export default async function DistributionPage() {
  const ctx = await requireManager();
  if (!hasFeature(ctx, "smart_distribution")) {
    return (
      <div>
        <PageHeader title="Smart Distribution" />
        <UpgradeGate feature="smart_distribution" isOwner={ctx.role === "owner"} />
      </div>
    );
  }
  const data = await loadCompanyData(ctx);
  const { analysis } = data;
  const t = ctx.engineSettings;
  const suggestions = suggestRebalancing(distributionContext(data), data.taskSkills, taskDepartmentMap(data), 8);
  const active = analysis.employees.filter((e) => e.status === "active");
  const overloaded = active.filter((e) => e.workload.week.status === "overloaded" || e.workload.week.status === "high").sort((a, b) => b.workload.week.workloadPct - a.workload.week.workloadPct);
  const available = active
    .filter((e) => e.workload.week.status === "low" && !e.workload.onTimeOffToday && e.workload.week.availableHours > 0)
    .sort((a, b) => b.workload.week.availableHours - a.workload.week.availableHours);
  const options = { ...buildTaskFormOptions(data), smartDistribution: true };

  return (
    <div>
      <PageHeader
        title="Smart Distribution"
        description="Suggestions for spreading work more evenly. Nothing changes until you approve it — WorkloadIQ never reassigns work on its own."
        actions={<NewTaskButton options={options} label="New task with suggestions" />}
      />

      <div className="mb-5 grid gap-5 lg:grid-cols-2">
        <Card data-tour="dist-busy">
          <CardHeader title="At or near capacity" description={`${overloaded.length} ${overloaded.length === 1 ? "person" : "people"} at ${t.thresholdHigh}% or more this week`} />
          <CardBody className="space-y-2.5 pt-0">
            {overloaded.length === 0 && <p className="text-sm text-muted">Nobody is near capacity this week.</p>}
            {overloaded.slice(0, 6).map((e) => (
              <PersonRow key={e.id} id={e.id} name={e.fullName} sub={`${formatHours(e.workload.week.demandHours)} of ${formatHours(e.workload.week.capacityHours)}`} pct={e.workload.week.workloadPct} status={e.workload.week.status} />
            ))}
          </CardBody>
        </Card>
        <Card data-tour="dist-available">
          <CardHeader title="Available capacity" description={`Below ${t.thresholdHealthy}% this week`} />
          <CardBody className="space-y-2.5 pt-0">
            {available.length === 0 && <p className="text-sm text-muted">No one has significant spare capacity this week.</p>}
            {available.slice(0, 6).map((e) => (
              <PersonRow key={e.id} id={e.id} name={e.fullName} sub={`${formatHours(e.workload.week.availableHours)} free`} pct={e.workload.week.workloadPct} status={e.workload.week.status} />
            ))}
          </CardBody>
        </Card>
      </div>

      <Card data-tour="dist-rebalance">
        <CardHeader
          title="Suggested rebalancing"
          description="Only tasks that haven't started, aren't urgent and have a single assignee are considered, so handovers stay simple."
        />
        {suggestions.length === 0 ? (
          <EmptyState
            icon={Scale}
            compact
            title="No rebalancing needed right now"
            description={overloaded.length ? "Some people are busy, but no movable task would fit someone else without pushing them too high." : "Work is reasonably balanced across the team."}
          />
        ) : (
          <RebalanceList suggestions={suggestions} />
        )}
        <div className="flex items-start gap-2 border-t border-border px-5 py-3 text-xs text-muted">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Suggestions look only at workload, skills, department and deadlines. They are not a judgment of anyone&apos;s performance. Talk to the people involved before moving work.
        </div>
      </Card>
    </div>
  );
}

function PersonRow({ id, name, sub, pct, status }: { id: string; name: string; sub: string; pct: number; status: Parameters<typeof WorkloadBadge>[0]["status"] }) {
  return (
    <Link href={`/employees/${id}`} className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-surface-2">
      <Avatar name={name} size={30} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{name}</span>
        <span className="block text-xs text-muted">{sub}</span>
      </span>
      <span className="tabular text-sm font-semibold">{pct}%</span>
      <WorkloadBadge status={status} />
    </Link>
  );
}
