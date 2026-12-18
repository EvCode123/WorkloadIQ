import type { Metadata } from "next";
import Link from "@/components/workspace";
import { CheckCircle2, Info } from "lucide-react";
import { requireManager, hasFeature } from "@/lib/data/context";
import { loadCompanyData } from "@/lib/data/company-data";
import { createClient } from "@/lib/supabase/server";
import { detectBottlenecks, type Bottleneck, type Severity } from "@/lib/workload/bottlenecks";
import { addDays } from "@/lib/workload/dates";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { UpgradeGate } from "@/components/billing/upgrade";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Bottlenecks" };

const SEV: Record<Severity, { label: string; cls: string; bar: string; icon: string }> = {
  critical: { label: "Critical", cls: "bg-st-over-soft text-st-over-ink", bar: "bg-st-over", icon: "!!" },
  high: { label: "High", cls: "bg-st-high-soft text-st-high-ink", bar: "bg-st-high", icon: "!" },
  medium: { label: "Medium", cls: "bg-st-healthy-soft text-st-healthy-ink", bar: "bg-st-healthy", icon: "•" },
  low: { label: "Low", cls: "bg-surface-3 text-muted", bar: "bg-border-strong", icon: "–" },
};

const TYPE_LABEL: Record<Bottleneck["type"], string> = {
  deadline_pressure: "Deadline pressure",
  project_overdue: "Project behind",
  department_overload: "Department overload",
  estimate_overrun: "Estimate overruns",
  too_many_assignments: "Too many parallel tasks",
  waiting_dependency: "Waiting on others",
  sustained_overload: "Sustained overload",
  capacity_gap: "Capacity gap",
  uneven_distribution: "Uneven distribution",
  unassigned_work: "Unassigned work",
};

function hrefFor(a: Bottleneck["affected"][number]) {
  if (!a.id) return null;
  if (a.kind === "employee") return `/employees/${a.id}`;
  if (a.kind === "project") return `/projects/${a.id}`;
  if (a.kind === "department") return `/workload?view=departments`;
  return null;
}

export default async function BottlenecksPage({ searchParams }: { searchParams: Promise<{ severity?: string }> }) {
  const ctx = await requireManager();
  if (!hasFeature(ctx, "bottlenecks")) {
    return (
      <div>
        <PageHeader title="Bottlenecks" />
        <UpgradeGate feature="bottlenecks" isOwner={ctx.role === "owner"} />
      </div>
    );
  }
  const sp = await searchParams;
  const data = await loadCompanyData(ctx);
  const supabase = await createClient();
  const { data: snaps } = await supabase
    .from("workload_snapshots")
    .select("employee_id, snapshot_date, workload_pct")
    .eq("company_id", ctx.company.id)
    .gte("snapshot_date", addDays(data.today, -21))
    .limit(10000);
  const all = detectBottlenecks(
    data.analysis,
    data.tasks,
    (snaps ?? []).map((s) => ({ employeeId: s.employee_id, snapshotDate: s.snapshot_date, workloadPct: Number(s.workload_pct) })),
  );
  const filter = (["critical", "high", "medium", "low"] as const).find((x) => x === sp.severity);
  const list = filter ? all.filter((b) => b.severity === filter) : all;
  const counts = Object.fromEntries((["critical", "high", "medium", "low"] as const).map((s) => [s, all.filter((b) => b.severity === s).length])) as Record<Severity, number>;

  return (
    <div>
      <PageHeader
        title="Bottlenecks"
        description="Where work is piling up, what's slowing delivery, and what you could do about it. Detected from your current tasks, deadlines and workload history."
      />

      <div className="mb-5 flex flex-wrap gap-2">
        <FilterChip href="/bottlenecks" active={!filter} label={`All (${all.length})`} />
        {(["critical", "high", "medium", "low"] as const).map((s) => (
          <FilterChip key={s} href={`/bottlenecks?severity=${s}`} active={filter === s} label={`${SEV[s].label} (${counts[s]})`} />
        ))}
      </div>

      {list.length === 0 ? (
        <Card>
          <EmptyState
            icon={CheckCircle2}
            title={all.length === 0 ? "No bottlenecks detected" : "Nothing at this severity"}
            description={
              all.length === 0
                ? data.tasks.length === 0
                  ? "Add tasks with estimates and deadlines — bottleneck detection needs real work to analyse."
                  : "Deadlines, workload and dependencies all look manageable right now."
                : "Choose another severity filter to see other issues."
            }
          />
        </Card>
      ) : (
        <div className="space-y-3">
          {list.map((b) => (
            <Card key={b.id} className="relative overflow-hidden">
              <span className={cn("absolute inset-y-0 left-0 w-1", SEV[b.severity].bar)} aria-hidden="true" />
              <div className="grid gap-5 p-5 pl-6 lg:grid-cols-[1fr_300px]">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold", SEV[b.severity].cls)}>
                      <span aria-hidden="true">{SEV[b.severity].icon}</span> {SEV[b.severity].label}
                    </span>
                    <span className="text-xs font-medium uppercase tracking-wide text-subtle">{TYPE_LABEL[b.type]}</span>
                  </div>
                  <h2 className="mt-2 font-semibold">{b.title}</h2>
                  <p className="mt-1 text-sm text-muted">{b.summary}</p>
                  {b.affected.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {b.affected.slice(0, 8).map((a, i) => {
                        const href = hrefFor(a);
                        const cls = "inline-flex items-center rounded-md border border-border bg-surface-2 px-2 py-0.5 text-xs";
                        return href ? (
                          <Link key={i} href={href} className={cn(cls, "hover:border-border-strong hover:text-primary")}>{a.name}</Link>
                        ) : (
                          <span key={i} className={cls}>{a.name}</span>
                        );
                      })}
                      {b.affected.length > 8 && <span className="text-xs text-muted">+{b.affected.length - 8} more</span>}
                    </div>
                  )}
                  {b.evidence.length > 0 && (
                    <details className="mt-3 text-sm">
                      <summary className="cursor-pointer text-xs font-medium text-muted hover:text-fg">Supporting data ({b.evidence.length})</summary>
                      <ul className="mt-2 space-y-1">
                        {b.evidence.map((e, i) => (
                          <li key={i} className="tabular text-xs text-muted">• {e}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                </div>
                <div className="rounded-xl bg-surface-2 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-subtle">Suggested next steps</p>
                  <ol className="mt-2 space-y-1.5 text-sm">
                    {b.nextSteps.map((n, i) => (
                      <li key={i} className="flex gap-2">
                        <span className="tabular text-subtle">{i + 1}.</span>
                        <span>{n}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <p className="mt-5 flex items-start gap-2 text-xs text-subtle">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        Late or slow work usually has causes outside one person&apos;s control — unclear estimates, competing priorities, or dependencies. These signals describe workload and process, not individual performance.
      </p>
    </div>
  );
}

function FilterChip({ href, active, label }: { href: string; active: boolean; label: string }) {
  return (
    <Link
      href={href}
      className={cn(
        "rounded-full border px-3 py-1 text-sm transition-colors",
        active ? "border-primary bg-primary-soft font-medium text-primary" : "border-border text-muted hover:border-border-strong hover:text-fg",
      )}
    >
      {label}
    </Link>
  );
}
