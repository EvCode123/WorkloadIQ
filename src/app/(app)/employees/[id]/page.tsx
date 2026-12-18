import type { Metadata } from "next";
import Link from "@/components/workspace";
import { notFound } from "next/navigation";
import { AlarmClock, CheckCircle2, ClipboardList, Clock, Gauge, Mail, CalendarRange, History } from "lucide-react";
import { requireContext, isManagerRole, isAdminRole, hasFeature } from "@/lib/data/context";
import { loadCompanyData, type CompanyData } from "@/lib/data/company-data";
import { createClient } from "@/lib/supabase/server";
import { weeklyForecast, displayStatus } from "@/lib/workload/engine";
import { addDays, formatDate } from "@/lib/workload/dates";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { StatCard } from "@/components/ui/stat-card";
import { WorkloadBadge, WorkloadBar } from "@/components/workload/workload-badge";
import { ForecastChart, TrendChart } from "@/components/charts/charts";
import { TaskStatusPill, PriorityBadge } from "@/components/workload/task-pills";
import { EmployeeActions } from "./employee-actions";
import { TimeOffManager } from "./time-off";
import { formatHours } from "@/lib/utils";
import { UpgradeInline } from "@/components/billing/upgrade";

export const metadata: Metadata = { title: "Employee profile" };

export default async function EmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireContext();
  const manager = isManagerRole(ctx.role);
  if (!manager && id !== ctx.employeeId) notFound();

  const data = await loadCompanyData(ctx);
  const emp = data.analysis.employees.find((e) => e.id === id);
  if (!emp) notFound();
  const row = data.employees.find((e) => e.id === id)!;
  const depts = row.departmentIds.map((d) => data.departments.find((x) => x.id === d)).filter((d): d is (typeof data.departments)[number] => Boolean(d));
  const w = emp.workload;
  const t = ctx.engineSettings;
  const today = data.today;

  const supabase = await createClient();
  const historyEnabled = hasFeature(ctx, "workload_history");
  const { data: snaps } = await supabase
    .from("workload_snapshots")
    .select("snapshot_date, workload_pct")
    .eq("employee_id", id)
    .gte("snapshot_date", addDays(today, -90))
    .order("snapshot_date");

  const forecast = weeklyForecast(emp, data.tasks, data.timeOff, today, t, 6);
  const myTasks = data.tasks.filter((x) => x.assigneeIds.includes(id));
  const active = myTasks.filter((x) => x.status !== "completed").sort((a, b) => (a.dueDate ?? "9999") < (b.dueDate ?? "9999") ? -1 : 1);
  const completed = myTasks.filter((x) => x.status === "completed").sort((a, b) => ((a.completedAt ?? "") > (b.completedAt ?? "") ? -1 : 1));
  const projectName = new Map(data.projects.map((p) => [p.id, p.name]));
  const skillNames = [...(data.employeeSkills.get(id) ?? [])].map((s) => data.skills.find((k) => k.id === s)?.name).filter(Boolean) as string[];
  const timeOff = data.timeOff.filter((x) => x.employeeId === id).sort((a, b) => (a.startDate < b.startDate ? 1 : -1));

  return (
    <div className="space-y-6">
      <Card className="overflow-hidden">
        <div className="h-20 bg-gradient-to-r from-[#6d5dfc]/20 via-[#3b82f6]/10 to-transparent" />
        <div className="-mt-10 flex flex-col gap-4 px-6 pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex items-end gap-4">
            <Avatar name={emp.fullName} size={76} className="ring-4" />
            <div className="pb-1">
              <h1 className="text-xl font-semibold tracking-tight">{emp.fullName}</h1>
              {row.jobTitles.length > 0 ? (
                <p className="text-sm text-muted">{row.jobTitles.join(" · ")}</p>
              ) : (
                <p className="text-sm text-muted">No job title</p>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {depts.map((dept, i) => (
                  <span key={dept.id} title={i === 0 ? "Main department" : "Also works in"}>
                    <Badge>
                      <span className="h-2 w-2 rounded-sm" style={{ background: dept.color }} />
                      {dept.name}
                    </Badge>
                  </span>
                ))}
                <Badge tone="neutral"><Clock className="h-3 w-3" /> {formatHours(emp.weeklyHours)}/week</Badge>
                {row.email && <Badge tone="neutral"><Mail className="h-3 w-3" /> {row.email}</Badge>}
                {emp.status === "inactive" ? <Badge tone="neutral">Inactive</Badge> : <WorkloadBadge status={w.week.status} />}
                {row.userId ? <Badge tone="primary">Has login</Badge> : null}
              </div>
            </div>
          </div>
          {manager && (
            <EmployeeActions
              canDelete={isAdminRole(ctx.role) && row.userId !== ctx.user.id}
              canInvite={isAdminRole(ctx.role) && !row.userId && !ctx.company.is_demo}
              departments={data.departments}
              skills={data.skills}
              initial={{
                id: emp.id,
                fullName: emp.fullName,
                email: row.email,
                jobTitles: row.jobTitles,
                departmentId: emp.departmentId,
                departmentIds: row.departmentIds,
                weeklyHours: emp.weeklyHours,
                status: emp.status,
                skillIds: [...(data.employeeSkills.get(id) ?? [])],
              }}
            />
          )}
        </div>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Current workload" value={`${w.week.workloadPct}%`} icon={Gauge} tone={w.week.status === "overloaded" ? "red" : w.week.status === "high" ? "orange" : w.week.status === "healthy" ? "blue" : "green"} hint={`${formatHours(w.week.demandHours)} scheduled of ${formatHours(w.week.capacityHours)} (next 7 days)`} tip="Scheduled work in the next 7 days ÷ this person's available hours in the same period (time off excluded)." />
        <StatCard label="Assigned tasks" value={w.activeTasks} icon={ClipboardList} hint={`${formatHours(w.remainingHours)} of work remaining`} />
        <StatCard label="Completed tasks" value={w.completedTasks} icon={CheckCircle2} tone="green" hint={`${w.completedLast30} in the last 30 days`} />
        <StatCard label="Overdue tasks" value={w.overdueTasks} icon={AlarmClock} tone={w.overdueTasks ? "red" : "default"} hint={w.waitingTasks ? `${w.waitingTasks} waiting on others` : undefined} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Workload periods" description="Scheduled work vs available hours" />
          <CardBody className="space-y-5">
            {[
              { label: "Next 7 days", p: w.week },
              { label: "Next 30 days", p: w.month },
            ].map(({ label, p }) => (
              <div key={label}>
                <div className="mb-1.5 flex items-baseline justify-between text-sm">
                  <span className="font-medium">{label}</span>
                  <span className="text-xs text-muted">{formatHours(p.demandHours)} / {formatHours(p.capacityHours)} · {formatHours(p.availableHours)} free</span>
                </div>
                <WorkloadBar pct={p.workloadPct} status={p.status} thresholdOverloaded={t.thresholdOverloaded} />
              </div>
            ))}
            <div className="border-t border-border pt-4">
              <p className="mb-2 text-sm font-medium">6-week capacity forecast</p>
              <ForecastChart height={220} data={forecast.map((f, i) => ({ label: i === 0 ? "Rest of week" : formatDate(f.weekStart), demand: f.demandHours, capacity: f.capacityHours }))} />
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Workload history" description="Daily workload % over the last 90 days" action={<History className="h-4 w-4 text-subtle" />} />
          <CardBody>
            {!historyEnabled ? (
              <UpgradeInline feature="workload_history" />
            ) : (snaps?.length ?? 0) < 2 ? (
              <p className="py-12 text-center text-sm text-muted">History builds up automatically each day. Check back tomorrow to see trends.</p>
            ) : (
              <TrendChart
                data={snaps!.map((s) => ({ label: formatDate(s.snapshot_date), pct: Number(s.workload_pct) }))}
                series={[{ key: "pct", label: "Workload", colorIndex: 0 }]}
                referenceY={{ value: t.thresholdOverloaded, label: "Capacity" }}
              />
            )}
          </CardBody>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Assigned tasks" description={`${active.length} active`} />
          <TaskMiniTable tasks={active} today={today} projectName={projectName} empty="No active tasks." />
          <CardHeader title="Task history" description={`${completed.length} completed`} className="border-t border-border pb-1 pt-5" />
          <TaskMiniTable tasks={completed.slice(0, 25)} today={today} projectName={projectName} empty="No completed tasks yet." showActual />
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader title="Availability" description="Time off reduces capacity on those days" action={<CalendarRange className="h-4 w-4 text-subtle" />} />
            <CardBody>
              <TimeOffManager employeeId={id} items={timeOff} canEdit={manager} today={today} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Skills" />
            <CardBody>
              {skillNames.length ? (
                <div className="flex flex-wrap gap-1.5">{skillNames.map((s) => <Badge key={s} tone="primary">{s}</Badge>)}</div>
              ) : (
                <p className="text-sm text-muted">No skills recorded.</p>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}

function TaskMiniTable({
  tasks,
  today,
  projectName,
  empty,
  showActual,
}: {
  tasks: CompanyData["tasks"];
  today: string;
  projectName: Map<string, string>;
  empty: string;
  showActual?: boolean;
}) {
  if (tasks.length === 0) return <p className="px-5 py-5 text-sm text-muted">{empty}</p>;
  return (
    <div className="overflow-x-auto pt-3">
      <table className="w-full min-w-[560px] text-sm">
        <thead className="bg-surface-2 text-xs text-muted">
          <tr>
            <th className="px-5 py-2 text-left font-medium">Task</th>
            <th className="px-3 py-2 text-left font-medium">Status</th>
            <th className="px-3 py-2 text-left font-medium">Priority</th>
            <th className="px-3 py-2 text-left font-medium">{showActual ? "Completed" : "Deadline"}</th>
            <th className="px-5 py-2 text-right font-medium">{showActual ? "Est. / actual" : "Estimate"}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {tasks.map((t) => (
            <tr key={t.id} className="hover:bg-surface-2">
              <td className="max-w-[260px] px-5 py-2.5">
                <Link href={`/tasks/${t.id}`} className="block truncate font-medium hover:text-primary">{t.title}</Link>
                {t.projectId && <span className="block truncate text-xs text-muted">{projectName.get(t.projectId)}</span>}
              </td>
              <td className="px-3 py-2.5"><TaskStatusPill status={displayStatus(t, today)} /></td>
              <td className="px-3 py-2.5"><PriorityBadge priority={t.priority} /></td>
              <td className="px-3 py-2.5 text-muted">{showActual ? formatDate(t.completedAt?.slice(0, 10)) : formatDate(t.dueDate)}</td>
              <td className="px-5 py-2.5 text-right tabular">
                {formatHours(t.estimatedHours)}
                {showActual && <span className="text-muted"> / {formatHours(t.actualHours)}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
