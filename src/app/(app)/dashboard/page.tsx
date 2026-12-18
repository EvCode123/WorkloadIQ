import type { Metadata } from "next";
import Link from "@/components/workspace";
import { after } from "next/server";
import {
  Activity,
  AlarmClock,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Flame,
  Gauge,
  Plus,
  TrendingUp,
  UserCheck,
  Users,
} from "lucide-react";
import { requireContext, isManagerRole, type AppContext } from "@/lib/data/context";
import { loadCompanyData, recordWorkloadSnapshots, type CompanyData } from "@/lib/data/company-data";
import { buildTeamRows } from "@/lib/data/rows";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { buttonClasses } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { WorkloadDistributionChart, SegmentBar } from "@/components/charts/charts";
import { TeamWorkloadTable } from "@/components/workload/team-table";
import { StatusLegend, WorkloadBadge, WorkloadBar } from "@/components/workload/workload-badge";
import { ActivityFeed } from "@/components/workload/activity-feed";
import { GettingStarted } from "./getting-started";
import { displayStatus } from "@/lib/workload/engine";
import { formatDate } from "@/lib/workload/dates";
import { formatHours } from "@/lib/utils";

export const metadata: Metadata = { title: "Dashboard" };

function greeting(timeZone: string) {
  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone }).format(new Date()));
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ welcome?: string; denied?: string; password?: string }> }) {
  const ctx = await requireContext();
  const sp = await searchParams;
  const data = await loadCompanyData(ctx);
  const firstName = (ctx.profile?.full_name || ctx.user.email).split(/[\s@]/)[0];

  if (!isManagerRole(ctx.role)) {
    return <EmployeeDashboard ctx={ctx} data={data} firstName={firstName} />;
  }

  // Keep workload history up to date (runs after the response is sent).
  const supabase = await createClient();
  after(() => recordWorkloadSnapshots(ctx.company.id, data, supabase));
  const { data: activity } = await supabase
    .from("activity_log")
    .select("id, action, actor_name, summary, created_at")
    .eq("company_id", ctx.company.id)
    .order("created_at", { ascending: false })
    .limit(12);

  const s = data.analysis.summary;
  const rows = buildTeamRows(data);
  const activeRows = rows.filter((r) => !r.inactive);
  const needsSetup = data.employees.length <= 1 || data.tasks.length === 0;
  const t = ctx.engineSettings;

  const attention = data.analysis.employees
    .filter((e) => e.status === "active" && (e.workload.week.status === "overloaded" || e.workload.overdueTasks > 0))
    .sort((a, b) => b.workload.week.workloadPct - a.workload.week.workloadPct)
    .slice(0, 5);
  const available = data.analysis.employees
    .filter((e) => e.status === "active" && e.workload.week.status === "low" && e.workload.week.availableHours > 0)
    .sort((a, b) => b.workload.week.availableHours - a.workload.week.availableHours)
    .slice(0, 4);

  const today = data.today;
  const statusCounts = { not_started: 0, in_progress: 0, waiting: 0, overdue: 0, completed: 0 };
  data.tasks.forEach((task) => statusCounts[displayStatus(task, today)]++);

  return (
    <div className="space-y-6">
      {sp.denied && (
        <div className="rounded-xl border border-st-high/40 bg-st-high-soft px-4 py-3 text-sm text-st-high-ink">You don&apos;t have access to that page.</div>
      )}
      <PageHeader
        title={`${greeting(ctx.company.timezone)}, ${firstName}`}
        description={`Here's how ${ctx.company.name} is using its capacity · ${formatDate(today, { weekday: "long", month: "long", day: "numeric" })}`}
        actions={
          <>
            <Link href="/employees?new=1" className={buttonClasses("secondary")}>
              <Users className="h-4 w-4" /> Add employee
            </Link>
            <Link href="/tasks?new=1" className={buttonClasses("primary")}>
              <Plus className="h-4 w-4" /> New task
            </Link>
          </>
        }
      />

      {needsSetup && (
        <GettingStarted
          hasDepartments={data.departments.length > 0}
          employeeCount={data.employees.length}
          hasProjects={data.projects.length > 0}
          hasTasks={data.tasks.length > 0}
          hasAssigned={data.tasks.some((x) => x.assigneeIds.length > 0)}
          welcome={!!sp.welcome}
        />
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total employees" value={s.totalEmployees} icon={Users} hint={`${s.activeEmployees} active · ${s.totalEmployees - s.activeEmployees} inactive`} />
        <StatCard label="Active employees" value={s.activeEmployees} icon={UserCheck} tone="blue" hint={`${formatHours(s.totalCapacityHours)} available in the next 7 days`} tip="Employees with status Active. Inactive employees don't count toward capacity or your plan's seat limit." />
        <StatCard label="Active tasks" value={s.activeTasks} icon={ClipboardList} hint={s.unassignedTasks ? `${s.unassignedTasks} unassigned` : "All assigned"} />
        <StatCard label="Completed tasks" value={s.completedTasks} icon={CheckCircle2} tone="green" hint="All time" />
        <StatCard label="Overdue tasks" value={s.overdueTasks} icon={AlarmClock} tone={s.overdueTasks ? "red" : "default"} hint={s.overdueTasks ? "Past their deadline and not completed" : "Nothing overdue"} />
        <StatCard label="Approaching capacity" value={s.approachingCapacity} icon={TrendingUp} tone={s.approachingCapacity ? "orange" : "default"} hint={`Workload ${t.thresholdHigh}–${t.thresholdOverloaded - 1}%`} />
        <StatCard label="Over capacity" value={s.overCapacity} icon={Flame} tone={s.overCapacity ? "red" : "default"} hint={`Workload ${t.thresholdOverloaded}% or more`} />
        <StatCard
          label="Average workload"
          value={`${s.averageWorkloadPct}%`}
          icon={Gauge}
          tone="blue"
          tip="Average of each active employee's workload % over the next 7 days."
          hint={`Company total: ${formatHours(s.totalDemandHours)} of ${formatHours(s.totalCapacityHours)}`}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title="Workload distribution"
            description="Scheduled work vs available hours for each person over the next 7 days"
            tip="Each bar is one employee's workload %. The dashed line marks 100% of their available hours."
          />
          <CardBody>
            {activeRows.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted">Add employees to see how work is distributed.</p>
            ) : (
              <>
                <WorkloadDistributionChart
                  overloadAt={t.thresholdOverloaded}
                  data={activeRows
                    .slice()
                    .sort((a, b) => b.pct - a.pct)
                    .slice(0, 20)
                    .map((r) => ({ name: r.name, pct: r.pct, status: r.status, demand: r.demandHours, capacity: r.capacityHours, activeTasks: r.activeTasks }))}
                />
                <div className="mt-4 border-t border-border pt-4">
                  <StatusLegend thresholds={{ healthy: t.thresholdHealthy, high: t.thresholdHigh, overloaded: t.thresholdOverloaded }} />
                </div>
              </>
            )}
          </CardBody>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Needs attention" description="Overloaded or holding overdue work" />
            <CardBody className="pt-3">
              {attention.length === 0 ? (
                <p className="flex items-center gap-2 text-sm text-muted">
                  <CheckCircle2 className="h-4 w-4 text-st-low" /> No one is overloaded and nothing is overdue.
                </p>
              ) : (
                <ul className="space-y-3">
                  {attention.map((e) => (
                    <li key={e.id}>
                      <Link href={`/employees/${e.id}`} className="block rounded-lg hover:bg-surface-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium">{e.fullName}</span>
                          <WorkloadBadge status={e.workload.week.status} />
                        </div>
                        <WorkloadBar className="mt-1.5" pct={e.workload.week.workloadPct} status={e.workload.week.status} thresholdOverloaded={t.thresholdOverloaded} />
                        {e.workload.overdueTasks > 0 && <p className="mt-1 text-xs text-st-over-ink">{e.workload.overdueTasks} overdue task{e.workload.overdueTasks > 1 ? "s" : ""}</p>}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Available capacity" description="People with room for more work" />
            <CardBody className="pt-3">
              {available.length === 0 ? (
                <p className="text-sm text-muted">No one currently has low workload.</p>
              ) : (
                <ul className="space-y-2.5">
                  {available.map((e) => (
                    <li key={e.id} className="flex items-center justify-between text-sm">
                      <Link href={`/employees/${e.id}`} className="truncate font-medium hover:text-primary">{e.fullName}</Link>
                      <span className="shrink-0 text-st-low-ink tabular">{formatHours(e.workload.week.availableHours)} free</span>
                    </li>
                  ))}
                </ul>
              )}
              <Link href="/distribution" className="mt-4 inline-flex items-center gap-1 text-[13px] font-medium text-primary hover:underline">
                Rebalance work <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </CardBody>
          </Card>
        </div>
      </div>

      <Card>
        <CardHeader
          title="Team Workload Overview"
          description="Every employee's current load, capacity and status"
          action={<Badge tone="neutral">{rows.length} people</Badge>}
        />
        <div className="pt-4">
          {rows.length === 0 ? (
            <p className="px-5 pb-6 text-sm text-muted">No employees yet.</p>
          ) : (
            <TeamWorkloadTable rows={rows} departments={data.departments} overloadAt={t.thresholdOverloaded} compact />
          )}
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Task status" description="All tasks in the workspace" />
          <CardBody>
            <SegmentBar
              segments={[
                { label: "Not started", value: statusCounts.not_started, color: "var(--subtle)" },
                { label: "In progress", value: statusCounts.in_progress, color: "var(--status-healthy)" },
                { label: "Waiting", value: statusCounts.waiting, color: "var(--accent)" },
                { label: "Overdue", value: statusCounts.overdue, color: "var(--status-over)" },
                { label: "Completed", value: statusCounts.completed, color: "var(--status-low)" },
              ]}
            />
            {data.analysis.departments.length > 0 && (
              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                {data.analysis.departments.slice(0, 6).map((d) => (
                  <div key={d.departmentId ?? "none"} className="rounded-xl border border-border p-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 truncate text-sm font-medium">
                        <span className="h-2.5 w-2.5 rounded-sm" style={{ background: d.color }} />
                        {d.name}
                      </span>
                      <span className="text-xs text-muted">{d.employeeCount} people</span>
                    </div>
                    <WorkloadBar pct={d.workloadPct} status={d.status} thresholdOverloaded={t.thresholdOverloaded} />
                  </div>
                ))}
              </div>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Recent activity" action={<Activity className="h-4 w-4 text-subtle" />} />
          <div className="pt-4">
            <ActivityFeed items={activity ?? []} />
          </div>
        </Card>
      </div>
    </div>
  );
}

function EmployeeDashboard({ ctx, data, firstName }: { ctx: AppContext; data: CompanyData; firstName: string }) {
  const me = data.analysis.employees.find((e) => e.id === ctx.employeeId);
  const today = data.today;
  const myTasks = data.tasks.filter((t) => ctx.employeeId && t.assigneeIds.includes(ctx.employeeId) && t.status !== "completed");
  const dueSoon = myTasks.filter((t) => t.dueDate).sort((a, b) => (a.dueDate! < b.dueDate! ? -1 : 1)).slice(0, 6);
  const overdue = myTasks.filter((t) => displayStatus(t, today) === "overdue");
  return (
    <div className="space-y-6">
      <PageHeader title={`${greeting(ctx.company.timezone)}, ${firstName}`} description={`Your workload at ${ctx.company.name}`} />
      {!me ? (
        <Card className="p-6 text-sm text-muted">Your account isn&apos;t linked to an employee profile yet. Ask an administrator to link it so your workload can be tracked.</Card>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="My workload" value={`${me.workload.week.workloadPct}%`} icon={Gauge} tone="blue" hint={<WorkloadBadge status={me.workload.week.status} />} tip="Your scheduled work over the next 7 days ÷ your available hours." />
            <StatCard label="Free this week" value={formatHours(me.workload.week.availableHours)} icon={TrendingUp} tone="green" hint={`of ${formatHours(me.workload.week.capacityHours)} available`} />
            <StatCard label="Active tasks" value={me.workload.activeTasks} icon={ClipboardList} hint={`${formatHours(me.workload.remainingHours)} remaining`} />
            <StatCard label="Overdue" value={me.workload.overdueTasks} icon={AlarmClock} tone={me.workload.overdueTasks ? "red" : "default"} />
          </div>
          <Card>
            <CardHeader title="Coming up" description="Your next deadlines" action={<Link href="/tasks" className="text-[13px] font-medium text-primary hover:underline">All my tasks</Link>} />
            <CardBody>
              {dueSoon.length === 0 ? (
                <p className="text-sm text-muted">No upcoming deadlines. Nice!</p>
              ) : (
                <ul className="divide-y divide-border">
                  {dueSoon.map((t) => (
                    <li key={t.id} className="flex items-center justify-between gap-3 py-2.5">
                      <Link href={`/tasks/${t.id}`} className="truncate text-sm font-medium hover:text-primary">{t.title}</Link>
                      <span className={displayStatus(t, today) === "overdue" ? "text-xs font-medium text-st-over-ink" : "text-xs text-muted"}>
                        {displayStatus(t, today) === "overdue" ? "Overdue · " : "Due "}
                        {formatDate(t.dueDate)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {overdue.length > 0 && <p className="mt-3 text-xs text-muted">Behind on something? Update the status or leave a comment so your manager knows what&apos;s blocking it.</p>}
            </CardBody>
          </Card>
        </>
      )}
    </div>
  );
}
