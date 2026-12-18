import type { Metadata } from "next";
import Link from "@/components/workspace";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowLeft, Gauge, Hourglass, ListChecks, Scale } from "lucide-react";
import { z } from "zod";
import { requireContext, isAdminRole, isManagerRole, hasFeature } from "@/lib/data/context";
import { loadCompanyData } from "@/lib/data/company-data";
import { buildTaskFormOptions, buildTaskRows } from "@/lib/data/rows";
import { remainingShare } from "@/lib/workload/engine";
import { formatDate } from "@/lib/workload/dates";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { StatCard } from "@/components/ui/stat-card";
import { EmptyState } from "@/components/ui/empty-state";
import { Avatar } from "@/components/ui/avatar";
import { HealthBadge, HEALTH_EXPLAINER } from "@/components/workload/project-health";
import { WorkloadBadge } from "@/components/workload/workload-badge";
import { InfoTip } from "@/components/ui/tooltip";
import { NewTaskButton } from "@/components/forms/task-buttons";
import { DeleteProjectButton, EditProjectButton } from "@/components/forms/project-form";
import { formatHours } from "@/lib/utils";
import { TaskBoard } from "../../tasks/task-board";

export const metadata: Metadata = { title: "Project" };

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const ctx = await requireContext();
  const data = await loadCompanyData(ctx);
  const project = data.projects.find((p) => p.id === id);
  const pw = data.analysis.projects.find((p) => p.projectId === id);
  if (!project || !pw) notFound();

  const manager = isManagerRole(ctx.role);
  const rows = buildTaskRows(data).filter((r) => r.projectId === id);
  const tasks = data.tasks.filter((t) => t.projectId === id);
  const dept = project.departmentId ? data.departments.find((d) => d.id === project.departmentId) : null;

  // Remaining hours each person holds on this project.
  const perPerson = new Map<string, number>();
  for (const t of tasks) {
    if (t.status === "completed") continue;
    const share = remainingShare(t);
    for (const a of t.assigneeIds) perPerson.set(a, (perPerson.get(a) ?? 0) + share);
  }
  const people = new Map(data.analysis.employees.map((e) => [e.id, e]));
  const contributors = [...perPerson.entries()]
    .map(([eid, hours]) => ({ e: people.get(eid), hours }))
    .filter((x): x is { e: NonNullable<typeof x.e>; hours: number } => !!x.e)
    .sort((a, b) => b.hours - a.hours);

  const estDelta = pw.estimatedOfTracked > 0 ? Math.round((pw.actualHours / pw.estimatedOfTracked - 1) * 100) : null;
  const options = manager ? { ...buildTaskFormOptions(data), smartDistribution: hasFeature(ctx, "smart_distribution") } : null;

  return (
    <div>
      <Link href="/projects" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg">
        <ArrowLeft className="h-4 w-4" /> All projects
      </Link>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <span className="h-3 w-3 rounded-full" style={{ background: project.color }} />
            <h1 className="text-[22px] font-semibold tracking-tight sm:text-2xl">{project.name}</h1>
            <HealthBadge health={pw.health} />
            <InfoTip text={HEALTH_EXPLAINER} />
          </div>
          <p className="mt-1 text-sm text-muted">
            {[
              dept?.name ?? "Cross-department",
              project.startDate ? `Started ${formatDate(project.startDate)}` : null,
              project.dueDate ? `Target ${formatDate(project.dueDate, { month: "short", day: "numeric", year: "numeric" })}` : "No target date",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {project.description && <p className="mt-3 max-w-2xl whitespace-pre-wrap text-sm text-fg">{project.description}</p>}
          {!manager && <p className="mt-2 text-xs text-subtle">You see only the tasks in this project that are assigned to you.</p>}
        </div>
        {manager && options && (
          <div className="flex shrink-0 gap-2">
            <NewTaskButton options={options} defaultProjectId={id} label="Add task" />
            <EditProjectButton
              departments={data.departments}
              initial={{
                id: project.id,
                name: project.name,
                description: project.description,
                status: project.status as "planning" | "active" | "on_hold" | "completed" | "archived",
                departmentId: project.departmentId,
                color: project.color,
                startDate: project.startDate,
                dueDate: project.dueDate,
              }}
            />
            {isAdminRole(ctx.role) && <DeleteProjectButton id={project.id} name={project.name} taskCount={pw.totalTasks} />}
          </div>
        )}
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Progress"
          icon={Gauge}
          value={`${pw.progressPct}%`}
          hint={pw.expectedProgressPct != null && pw.status !== "completed" ? `Expected by now: ${pw.expectedProgressPct}%` : `${pw.completedTasks}/${pw.totalTasks} tasks done`}
          tip="Weighted by estimated hours."
        />
        <StatCard label="Remaining work" icon={Hourglass} value={formatHours(pw.remainingHours)} hint={`${formatHours(pw.weekDemandHours)} scheduled in the next 7 days`} />
        <StatCard label="Overdue tasks" icon={AlertTriangle} value={String(pw.overdueTasks)} tone={pw.overdueTasks ? "red" : undefined} hint={`${pw.waitingTasks} waiting`} />
        <StatCard
          label="Estimate accuracy"
          icon={Scale}
          value={estDelta == null ? "—" : `${estDelta > 0 ? "+" : ""}${estDelta}%`}
          hint={
            estDelta == null
              ? "Log actual hours on completed tasks to compare"
              : `${formatHours(pw.actualHours)} actual vs ${formatHours(pw.estimatedOfTracked)} estimated`
          }
          tone={estDelta != null && estDelta > 25 ? "orange" : undefined}
          tip="Compares actual hours with estimates on completed tasks that have actual hours logged. Positive = took longer than estimated."
        />
      </div>

      {contributors.length > 0 && (
        <Card className="mb-5">
          <CardHeader title="Who holds the remaining work" description="Open hours on this project, per person" />
          <CardBody className="grid gap-x-6 gap-y-3 pt-0 sm:grid-cols-2 xl:grid-cols-3">
            {contributors.map(({ e, hours }) => {
              const pct = pw.remainingHours > 0 ? Math.round((hours / pw.remainingHours) * 100) : 0;
              const inner = (
                <>
                  <div className="flex items-center gap-2.5">
                    <Avatar name={e.fullName} size={28} />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{e.fullName}</span>
                    <span className="tabular text-sm">{formatHours(hours)}</span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2 pl-[38px]">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3" title={`${pct}% of remaining project hours`}>
                      <div className="h-full rounded-full" style={{ width: `${pct}%`, background: project.color }} />
                    </div>
                    {manager && <WorkloadBadge status={e.workload.week.status} />}
                  </div>
                </>
              );
              return manager ? (
                <Link key={e.id} href={`/employees/${e.id}`} className="-mx-2 block rounded-lg px-2 py-1.5 hover:bg-surface-2">
                  {inner}
                </Link>
              ) : (
                <div key={e.id} className="py-1.5">{inner}</div>
              );
            })}
          </CardBody>
        </Card>
      )}

      {rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={ListChecks}
            title="No tasks in this project yet"
            description="Add tasks with estimates and deadlines to track this project's progress and workload."
            action={manager && options ? <NewTaskButton options={options} defaultProjectId={id} label="Add task" /> : null}
          />
        </Card>
      ) : (
        <TaskBoard
          rows={rows}
          canManage={manager}
          myEmployeeId={ctx.employeeId}
          people={data.employees.map((e) => ({ id: e.id, name: e.fullName }))}
          projects={[]}
          today={data.today}
          warningDays={ctx.settings.deadline_warning_days}
          initial={{ view: "board" }}
        />
      )}
    </div>
  );
}
