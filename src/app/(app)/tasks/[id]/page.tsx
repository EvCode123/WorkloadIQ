import type { Metadata } from "next";
import Link from "@/components/workspace";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarDays, Clock, FolderKanban, Hourglass, Tag, UserRound } from "lucide-react";
import { z } from "zod";
import { requireContext, isManagerRole, hasFeature } from "@/lib/data/context";
import { loadCompanyData } from "@/lib/data/company-data";
import { buildTaskFormOptions } from "@/lib/data/rows";
import { createClient } from "@/lib/supabase/server";
import { isOverdue, remainingHours } from "@/lib/workload/engine";
import { daysBetween, formatDate } from "@/lib/workload/dates";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { PriorityBadge, TaskStatusPill } from "@/components/workload/task-pills";
import { WorkloadBadge } from "@/components/workload/workload-badge";
import { EditTaskButton } from "@/components/forms/task-buttons";
import { formatHours, timeAgo } from "@/lib/utils";
import { ProgressForm } from "./progress-form";
import { Comments } from "./comments";
import { DeleteTaskButton } from "./delete-task";

export const metadata: Metadata = { title: "Task" };

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const ctx = await requireContext();
  const data = await loadCompanyData(ctx);
  // RLS already limits data.tasks to tasks this user may see.
  const task = data.tasks.find((t) => t.id === id);
  if (!task) notFound();

  const manager = isManagerRole(ctx.role);
  const isAssignee = !!ctx.employeeId && task.assigneeIds.includes(ctx.employeeId);
  const canUpdate = manager || isAssignee;
  const supabase = await createClient();

  const [{ data: comments }, { data: activity }] = await Promise.all([
    supabase.from("task_comments").select("id, author_id, body, created_at").eq("task_id", id).order("created_at", { ascending: true }).limit(500),
    manager
      ? supabase.from("activity_log").select("id, summary, created_at").eq("entity_id", id).order("created_at", { ascending: false }).limit(20)
      : Promise.resolve({ data: [] as { id: string; summary: string; created_at: string }[] }),
  ]);
  const authorIds = [...new Set((comments ?? []).map((c) => c.author_id).filter((x): x is string => !!x))];
  // Display names only (works for every role; no emails are exposed).
  const { data: members } = authorIds.length
    ? await supabase.rpc("member_names", { p_company: ctx.company.id })
    : { data: [] as { user_id: string; full_name: string }[] };
  const authorName = new Map((members ?? []).map((a) => [a.user_id, a.full_name || "Teammate"]));

  const project = task.projectId ? data.projects.find((p) => p.id === task.projectId) : undefined;
  const people = new Map(data.analysis.employees.map((e) => [e.id, e]));
  const deptName = new Map(data.departments.map((d) => [d.id, d.name]));
  const skillName = new Map(data.skills.map((s) => [s.id, s.name]));
  const taskSkills = (data.taskSkills.get(task.id) ?? []).map((s) => skillName.get(s)).filter(Boolean) as string[];
  const overdue = isOverdue(task, data.today);
  const remaining = remainingHours(task);
  const daysLeft = task.dueDate ? daysBetween(data.today, task.dueDate) : null;
  const waitingOn = task.waitingOnEmployeeId ? people.get(task.waitingOnEmployeeId) : undefined;

  const formOptions = manager ? { ...buildTaskFormOptions(data), smartDistribution: hasFeature(ctx, "smart_distribution") } : null;
  if (formOptions) {
    for (const aid of task.assigneeIds) {
      const p = people.get(aid);
      if (p && !formOptions.people.some((x) => x.id === aid))
        formOptions.people.push({ id: aid, name: p.fullName, pct: p.workload.week.workloadPct, status: p.workload.week.status });
    }
  }

  return (
    <div>
      <Link href="/tasks" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg">
        <ArrowLeft className="h-4 w-4" /> All tasks
      </Link>

      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <TaskStatusPill status={task.status} />
            {overdue && <TaskStatusPill status="overdue" />}
            <PriorityBadge priority={task.priority} />
          </div>
          <h1 className="text-[22px] font-semibold tracking-tight sm:text-2xl">{task.title}</h1>
          {project && (
            <Link href={`/projects/${project.id}`} className="mt-1 inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg">
              <span className="h-2 w-2 rounded-full" style={{ background: project.color }} /> {project.name}
            </Link>
          )}
        </div>
        {manager && formOptions && (
          <div className="flex gap-2">
            <EditTaskButton
              options={formOptions}
              initial={{
                id: task.id,
                title: task.title,
                description: task.description,
                projectId: task.projectId,
                status: task.status,
                priority: task.priority,
                estimatedHours: task.estimatedHours,
                actualHours: task.actualHours,
                progress: task.progress,
                startDate: task.startDate,
                dueDate: task.dueDate,
                assigneeIds: task.assigneeIds,
                skillIds: data.taskSkills.get(task.id) ?? [],
              }}
            />
            <DeleteTaskButton taskId={task.id} title={task.title} />
          </div>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          <Card>
            <CardHeader title="Description" />
            <CardBody>
              {task.description ? (
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-fg">{task.description}</p>
              ) : (
                <p className="text-sm text-subtle">No description provided.</p>
              )}
              {task.status === "waiting" && (
                <div className="mt-4 rounded-xl border border-border bg-surface-2 p-3 text-sm">
                  <p className="font-medium">Waiting{waitingOn ? ` on ${waitingOn.fullName}` : ""}</p>
                  {task.waitingReason && <p className="mt-0.5 text-muted">{task.waitingReason}</p>}
                </div>
              )}
            </CardBody>
          </Card>

          {canUpdate ? (
            <Card>
              <CardHeader
                title={isAssignee && !manager ? "Update your progress" : "Progress"}
                description="Keeping progress current makes everyone's workload numbers accurate."
              />
              <CardBody>
                <ProgressForm
                  taskId={task.id}
                  status={task.status}
                  progress={task.progress}
                  actualHours={task.actualHours}
                  waitingOnEmployeeId={task.waitingOnEmployeeId}
                  waitingReason={task.waitingReason}
                  people={data.employees.filter((e) => e.status === "active").map((e) => ({ id: e.id, name: e.fullName }))}
                />
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="Comments" description={`${comments?.length ?? 0} comment${comments?.length === 1 ? "" : "s"}`} />
            <CardBody>
              <Comments
                taskId={task.id}
                currentUserId={ctx.user.id}
                canModerate={manager}
                comments={(comments ?? []).map((c) => ({
                  id: c.id,
                  body: c.body,
                  createdAt: c.created_at,
                  authorId: c.author_id,
                  authorName: c.author_id ? (authorName.get(c.author_id) ?? "Former member") : "Former member",
                }))}
              />
            </CardBody>
          </Card>
        </div>

        <aside className="space-y-5">
          <Card>
            <CardBody className="space-y-3.5 text-sm">
              <Detail icon={CalendarDays} label="Deadline">
                {task.dueDate ? (
                  <span className={overdue ? "font-medium text-st-over-ink" : ""}>
                    {formatDate(task.dueDate, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}
                    {task.status !== "completed" && daysLeft !== null && (
                      <span className="block text-xs text-muted">
                        {daysLeft < 0 ? `${-daysLeft} days past due` : daysLeft === 0 ? "Due today" : `${daysLeft} days left`}
                      </span>
                    )}
                  </span>
                ) : (
                  <span className="text-subtle">No deadline</span>
                )}
              </Detail>
              {task.startDate && <Detail icon={CalendarDays} label="Start">{formatDate(task.startDate, { month: "short", day: "numeric", year: "numeric" })}</Detail>}
              <Detail icon={Clock} label="Estimate">{formatHours(task.estimatedHours)}</Detail>
              <Detail icon={Hourglass} label="Remaining">
                {formatHours(remaining)} <span className="text-xs text-muted">({task.progress}% done)</span>
              </Detail>
              <Detail icon={Clock} label="Actual hours">
                {task.actualHours != null ? (
                  <>
                    {formatHours(task.actualHours)}
                    {task.estimatedHours > 0 && task.actualHours > task.estimatedHours * 1.25 && (
                      <span className="block text-xs text-st-high-ink">
                        {Math.round((task.actualHours / task.estimatedHours - 1) * 100)}% over estimate
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-subtle">Not logged</span>
                )}
              </Detail>
              {project && (
                <Detail icon={FolderKanban} label="Project">
                  <Link href={`/projects/${project.id}`} className="hover:text-primary">{project.name}</Link>
                </Detail>
              )}
              {taskSkills.length > 0 && (
                <Detail icon={Tag} label="Skills">
                  <span className="flex flex-wrap gap-1">
                    {taskSkills.map((s) => (
                      <Badge key={s}>{s}</Badge>
                    ))}
                  </span>
                </Detail>
              )}
              <div className="border-t border-border pt-3 text-xs text-subtle">
                Created {timeAgo(task.createdAt)} · Updated {timeAgo(task.updatedAt)}
                {task.completedAt && <> · Completed {timeAgo(task.completedAt)}</>}
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Assigned to" description={task.assigneeIds.length > 1 ? "Remaining hours are split evenly between assignees." : undefined} />
            <CardBody className="space-y-3">
              {task.assigneeIds.length === 0 && (
                <p className="flex items-center gap-2 text-sm text-st-high-ink">
                  <UserRound className="h-4 w-4" /> Nobody is assigned yet.
                </p>
              )}
              {task.assigneeIds.map((aid) => {
                const p = people.get(aid);
                if (!p) return null;
                const inner = (
                  <>
                    <Avatar name={p.fullName} size={32} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{p.fullName}</span>
                      <span className="block truncate text-xs text-muted">
                        {[p.jobTitle, p.departmentId ? deptName.get(p.departmentId) : null].filter(Boolean).join(" · ") || "—"}
                      </span>
                    </span>
                    {manager && (
                      <span className="flex flex-col items-end gap-0.5">
                        <WorkloadBadge status={p.workload.week.status} />
                        <span className="tabular text-[11px] text-muted">{p.workload.week.workloadPct}%</span>
                      </span>
                    )}
                  </>
                );
                return manager ? (
                  <Link key={aid} href={`/employees/${aid}`} className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-surface-2">
                    {inner}
                  </Link>
                ) : (
                  <div key={aid} className="flex items-center gap-3">{inner}</div>
                );
              })}
            </CardBody>
          </Card>

          {manager && (activity?.length ?? 0) > 0 && (
            <Card>
              <CardHeader title="History" />
              <CardBody>
                <ol className="space-y-2.5">
                  {activity!.map((a) => (
                    <li key={a.id} className="text-xs">
                      <p className="text-fg">{a.summary}</p>
                      <p className="text-subtle">{timeAgo(a.created_at)}</p>
                    </li>
                  ))}
                </ol>
              </CardBody>
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}

function Detail({ icon: Icon, label, children }: { icon: React.ComponentType<{ className?: string }>; label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-subtle" />
      <div className="min-w-0 flex-1">
        <p className="text-xs text-muted">{label}</p>
        <div className="text-fg">{children}</div>
      </div>
    </div>
  );
}
