import type { Metadata } from "next";
import Link from "@/components/workspace";
import { Activity, Building2, CalendarRange, Gauge, Users } from "lucide-react";
import { requireManager, hasFeature } from "@/lib/data/context";
import { loadCompanyData } from "@/lib/data/company-data";
import { createClient } from "@/lib/supabase/server";
import { departmentsOf, weeklyForecast, workloadStatus, round1 } from "@/lib/workload/engine";
import { addDays, formatDate } from "@/lib/workload/dates";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { StatCard } from "@/components/ui/stat-card";
import { LinkTabs } from "@/components/ui/tabs";
import { EmptyState } from "@/components/ui/empty-state";
import { InfoTip } from "@/components/ui/tooltip";
import { UpgradeInline } from "@/components/billing/upgrade";
import { StatusLegend, WorkloadBar } from "@/components/workload/workload-badge";
import { HealthBadge } from "@/components/workload/project-health";
import { ForecastChart, PercentBars, TrendChart } from "@/components/charts/charts";
import { formatHours } from "@/lib/utils";

export const metadata: Metadata = { title: "Workload analysis" };

type View = "people" | "departments" | "projects" | "trends";

export default async function WorkloadPage({ searchParams }: { searchParams: Promise<{ view?: string; period?: string }> }) {
  const ctx = await requireManager();
  const sp = await searchParams;
  const view: View = (["people", "departments", "projects", "trends"] as const).find((v) => v === sp.view) ?? "people";
  const period = sp.period === "month" ? "month" : "week";
  const data = await loadCompanyData(ctx);
  const { analysis } = data;
  const t = ctx.engineSettings;
  const active = analysis.employees.filter((e) => e.status === "active");
  const s = analysis.summary;

  if (active.length === 0) {
    return (
      <div>
        <PageHeader title="Workload analysis" />
        <Card>
          <EmptyState
            icon={Gauge}
            title="No workload to analyse yet"
            description="Add employees with their weekly hours, then assign tasks with estimates and deadlines."
            action={<Link href="/employees?new=1" className="text-sm font-medium text-primary hover:underline">Add an employee</Link>}
          />
        </Card>
      </div>
    );
  }

  // Company-wide 6-week forecast: sum of each person's scheduled vs available hours.
  const weeks = new Map<string, { demand: number; capacity: number }>();
  for (const e of active) {
    for (const w of weeklyForecast(e, data.tasks, data.timeOff, data.today, t, 6)) {
      const cur = weeks.get(w.weekStart) ?? { demand: 0, capacity: 0 };
      cur.demand += w.demandHours;
      cur.capacity += w.capacityHours;
      weeks.set(w.weekStart, cur);
    }
  }
  const forecast = [...weeks.entries()].map(([ws, v], i) => ({ label: i === 0 ? "Rest of this week" : `Wk of ${formatDate(ws)}`, demand: round1(v.demand), capacity: round1(v.capacity) }));
  const monthPct = (() => {
    const cap = active.reduce((a, e) => a + e.workload.month.capacityHours, 0);
    const dem = active.reduce((a, e) => a + e.workload.month.demandHours, 0);
    return cap > 0 ? Math.round((dem / cap) * 100) : 0;
  })();

  const tabs = [
    { key: "people", label: "People", href: "/workload?view=people" },
    { key: "departments", label: "Departments", href: "/workload?view=departments" },
    { key: "projects", label: "Projects", href: "/workload?view=projects" },
    { key: "trends", label: "Trends & forecast", href: "/workload?view=trends" },
  ];

  return (
    <div>
      <PageHeader
        title="Workload analysis"
        description={
          <>
            Workload % = scheduled remaining hours ÷ available hours in the period. Completed tasks are excluded; remaining work is spread across the working days until each deadline.
          </>
        }
        actions={<StatusLegend thresholds={{ healthy: t.thresholdHealthy, high: t.thresholdHigh, overloaded: t.thresholdOverloaded }} />}
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Team workload · next 7 days" icon={Gauge} value={`${s.companyWorkloadPct}%`} hint={`${formatHours(s.totalDemandHours)} scheduled of ${formatHours(s.totalCapacityHours)} available`} tip="Total scheduled hours divided by total available hours across all active employees." />
        <StatCard label="Team workload · next 30 days" icon={CalendarRange} value={`${monthPct}%`} hint="Includes work due later this month" />
        <StatCard label="Spare capacity this week" icon={Users} value={formatHours(s.totalAvailableHours)} hint={`${s.availableCapacity} people below ${t.thresholdHealthy}%`} tone="green" />
        <StatCard label="Over capacity" icon={Activity} value={String(s.overCapacity)} hint={`${s.approachingCapacity} more approaching capacity`} tone={s.overCapacity ? "red" : undefined} />
      </div>

      <LinkTabs tabs={tabs} active={view} />

      {view === "people" && (
        <Card>
          <CardHeader
            title="Workload by person"
            description={period === "week" ? "Next 7 days" : "Next 30 days"}
            action={
              <div className="flex gap-1 text-sm">
                <Link href="/workload?view=people&period=week" className={period === "week" ? "rounded-md bg-surface-3 px-2 py-1 font-medium" : "rounded-md px-2 py-1 text-muted hover:text-fg"}>Week</Link>
                <Link href="/workload?view=people&period=month" className={period === "month" ? "rounded-md bg-surface-3 px-2 py-1 font-medium" : "rounded-md px-2 py-1 text-muted hover:text-fg"}>Month</Link>
              </div>
            }
          />
          <CardBody>
            <PercentBars
              overloadAt={t.thresholdOverloaded}
              data={[...active]
                .sort((a, b) => b.workload[period].workloadPct - a.workload[period].workloadPct)
                .map((e) => ({
                  name: e.fullName,
                  pct: e.workload[period].workloadPct,
                  status: e.workload[period].status,
                  detail: `${formatHours(e.workload[period].demandHours)} of ${formatHours(e.workload[period].capacityHours)} · ${e.workload.activeTasks} active tasks`,
                }))}
            />
          </CardBody>
        </Card>
      )}

      {view === "departments" && (
        <div className="space-y-5">
          {analysis.departments.length === 0 ? (
            <Card>
              <EmptyState icon={Building2} title="No departments yet" description="Create departments in Settings and assign employees to compare workload across teams." />
            </Card>
          ) : (
            <>
              <Card>
                <CardHeader title="Department workload" description="Next 7 days" />
                <CardBody>
                  <PercentBars
                    overloadAt={t.thresholdOverloaded}
                    data={analysis.departments.map((d) => ({
                      name: d.name,
                      pct: d.workloadPct,
                      status: d.status,
                      detail: `${formatHours(d.demandHours)} of ${formatHours(d.capacityHours)} · ${d.employeeCount} people`,
                    }))}
                  />
                </CardBody>
              </Card>
              <Card className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b border-border bg-surface-2 text-left text-xs text-muted">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Department</th>
                      <th className="px-3 py-2.5 text-right font-medium">People</th>
                      <th className="px-3 py-2.5 text-right font-medium">Available</th>
                      <th className="px-3 py-2.5 text-right font-medium">Scheduled</th>
                      <th className="px-3 py-2.5 font-medium">Workload</th>
                      <th className="px-3 py-2.5 text-right font-medium">Overloaded</th>
                      <th className="px-3 py-2.5 text-right font-medium">Active tasks</th>
                      <th className="px-4 py-2.5 text-right font-medium">Overdue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {analysis.departments.map((d) => (
                      <tr key={d.departmentId ?? "none"}>
                        <td className="px-4 py-2.5 font-medium">
                          <span className="mr-2 inline-block h-2 w-2 rounded-full" style={{ background: d.color }} />
                          {d.name}
                        </td>
                        <td className="tabular px-3 py-2.5 text-right">{d.employeeCount}</td>
                        <td className="tabular px-3 py-2.5 text-right">{formatHours(d.capacityHours)}</td>
                        <td className="tabular px-3 py-2.5 text-right">{formatHours(d.demandHours)}</td>
                        <td className="min-w-[180px] px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <WorkloadBar pct={d.workloadPct} status={d.status} thresholdOverloaded={t.thresholdOverloaded} className="flex-1" />
                            <span className="tabular w-10 text-right text-xs">{d.workloadPct}%</span>
                          </div>
                        </td>
                        <td className={`tabular px-3 py-2.5 text-right ${d.overloadedCount ? "font-semibold text-st-over-ink" : ""}`}>{d.overloadedCount}</td>
                        <td className="tabular px-3 py-2.5 text-right">{d.activeTasks}</td>
                        <td className={`tabular px-4 py-2.5 text-right ${d.overdueTasks ? "text-st-over-ink" : ""}`}>{d.overdueTasks}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            </>
          )}
        </div>
      )}

      {view === "projects" && (
        <Card className="overflow-x-auto">
          {analysis.projects.filter((p) => p.status !== "archived").length === 0 ? (
            <EmptyState icon={Building2} title="No projects yet" description="Group tasks into projects to see how much capacity each one consumes." />
          ) : (
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-surface-2 text-left text-xs text-muted">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Project</th>
                  <th className="px-3 py-2.5 font-medium">Schedule</th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    This week <InfoTip text="Hours of this project's remaining work scheduled in the next 7 days." />
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">Share of team</th>
                  <th className="px-3 py-2.5 text-right font-medium">Remaining</th>
                  <th className="px-3 py-2.5 text-right font-medium">Progress</th>
                  <th className="px-4 py-2.5 text-right font-medium">People</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {analysis.projects
                  .filter((p) => p.status !== "archived")
                  .sort((a, b) => b.weekDemandHours - a.weekDemandHours)
                  .map((p) => (
                    <tr key={p.projectId} className="hover:bg-surface-2">
                      <td className="px-4 py-2.5">
                        <Link href={`/projects/${p.projectId}`} className="font-medium hover:text-primary">
                          <span className="mr-2 inline-block h-2 w-2 rounded-full" style={{ background: p.color }} />
                          {p.name}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5"><HealthBadge health={p.health} /></td>
                      <td className="tabular px-3 py-2.5 text-right">{formatHours(p.weekDemandHours)}</td>
                      <td className="tabular px-3 py-2.5 text-right">{s.totalCapacityHours > 0 ? Math.round((p.weekDemandHours / s.totalCapacityHours) * 100) : 0}%</td>
                      <td className="tabular px-3 py-2.5 text-right">{formatHours(p.remainingHours)}</td>
                      <td className="tabular px-3 py-2.5 text-right">{p.progressPct}%</td>
                      <td className="tabular px-4 py-2.5 text-right">{p.contributors}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
        </Card>
      )}

      {view === "trends" && <Trends ctxHasHistory={hasFeature(ctx, "workload_history")} companyId={ctx.company.id} today={data.today} forecast={forecast} departments={analysis.departments} employeeDept={new Map(active.map((e) => [e.id, departmentsOf(e)]))} thresholds={t} />}
    </div>
  );
}

async function Trends({
  ctxHasHistory,
  companyId,
  today,
  forecast,
  departments,
  employeeDept,
  thresholds,
}: {
  ctxHasHistory: boolean;
  companyId: string;
  today: string;
  forecast: { label: string; demand: number; capacity: number }[];
  departments: { departmentId: string | null; name: string }[];
  employeeDept: Map<string, string[]>;
  thresholds: Parameters<typeof workloadStatus>[1];
}) {
  let trend: Record<string, string | number | null>[] = [];
  let series: { key: string; label: string; colorIndex: number }[] = [];
  if (ctxHasHistory) {
    const supabase = await createClient();
    const { data: snaps } = await supabase
      .from("workload_snapshots")
      .select("snapshot_date, employee_id, capacity_hours, demand_hours")
      .eq("company_id", companyId)
      .gte("snapshot_date", addDays(today, -90))
      .order("snapshot_date")
      .limit(20000);
    // Aggregate hours (not averages of %) so big and small teams are weighted correctly.
    const depts = departments.filter((d) => d.departmentId).slice(0, 6);
    const byDate = new Map<string, Map<string, { c: number; d: number }>>();
    for (const r of snaps ?? []) {
      const m = byDate.get(r.snapshot_date) ?? new Map();
      const mine = employeeDept.get(r.employee_id) ?? [];
      for (const key of ["all", ...mine.filter((id) => depts.some((d) => d.departmentId === id))]) {
        const cur = m.get(key) ?? { c: 0, d: 0 };
        cur.c += Number(r.capacity_hours);
        cur.d += Number(r.demand_hours);
        m.set(key, cur);
      }
      byDate.set(r.snapshot_date, m);
    }
    trend = [...byDate.entries()].map(([date, m]) => {
      const row: Record<string, string | number | null> = { label: formatDate(date) };
      for (const key of ["all", ...depts.map((d) => d.departmentId!)]) {
        const v = m.get(key);
        row[key] = v && v.c > 0 ? Math.round((v.d / v.c) * 100) : null;
      }
      return row;
    });
    series = [{ key: "all", label: "Whole team", colorIndex: 0 }, ...depts.map((d, i) => ({ key: d.departmentId!, label: d.name, colorIndex: i + 1 }))];
  }

  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Card>
        <CardHeader title="Capacity forecast" description="Scheduled vs available hours, next 6 weeks" tip="Based on current tasks and deadlines. New work added later will raise future weeks." />
        <CardBody>
          <ForecastChart data={forecast} />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Workload trend" description="Daily team workload %, last 90 days" />
        <CardBody>
          {!ctxHasHistory ? (
            <UpgradeInline feature="workload_history" />
          ) : trend.length < 2 ? (
            <p className="py-16 text-center text-sm text-muted">A snapshot is recorded each day. Trends appear after two days of history.</p>
          ) : (
            <TrendChart data={trend} series={series} referenceY={{ value: thresholds.thresholdOverloaded, label: "Capacity" }} />
          )}
        </CardBody>
      </Card>
    </div>
  );
}
