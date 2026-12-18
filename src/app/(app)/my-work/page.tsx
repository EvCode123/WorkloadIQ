import type { Metadata } from "next";
import Link from "@/components/workspace";
import { CheckCircle2, ClipboardList, Gauge, PartyPopper, Target, UserX } from "lucide-react";
import { requireContext, isAdminRole } from "@/lib/data/context";
import { loadCompanyData } from "@/lib/data/company-data";
import { remainingShare, round1 } from "@/lib/workload/engine";
import { addDays, formatDate } from "@/lib/workload/dates";
import { taskUrgency, URGENCY_META, type UrgencyLevel } from "@/lib/workload/urgency";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { LinkTabs } from "@/components/ui/tabs";
import { WorkloadBadge } from "@/components/workload/workload-badge";
import { cn, formatHours } from "@/lib/utils";
import { MyTaskCard, type MyTask } from "./task-card";
import { URGENCY_CLS } from "./urgency-styles";

export const metadata: Metadata = { title: "My work" };

const LEVELS: UrgencyLevel[] = [5, 4, 3, 2, 1];

export default async function MyWorkPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const ctx = await requireContext();
  const show = (await searchParams).show === "done" ? "done" : "todo";
  const firstName = ctx.preview
    ? (ctx.preview.name?.split(/\s/)[0] ?? "there")
    : (ctx.profile?.full_name || ctx.user.email).split(/[\s@]/)[0];

  // A generic employee view still shows the page, just with nothing assigned.
  if (!ctx.employeeId && !ctx.preview) {
    return (
      <div>
        <PageHeader title="My work" />
        <Card>
          <EmptyState
            icon={UserX}
            title="Your account isn't linked to an employee profile"
            description={
              isAdminRole(ctx.role)
                ? "Tasks are assigned to employee profiles. Add yourself as an employee using the same email address as your login, and your tasks will appear here."
                : "Tasks are assigned to employee profiles. Ask an administrator to add you as an employee with the same email address as your login."
            }
            action={isAdminRole(ctx.role) ? <Link href="/employees?new=1" className="text-sm font-medium text-primary hover:underline">Add an employee</Link> : undefined}
          />
        </Card>
      </div>
    );
  }

  const data = await loadCompanyData(ctx);
  const me = data.analysis.employees.find((e) => e.id === ctx.employeeId);
  const today = data.today;
  const workingDays = ctx.engineSettings.workingDays;
  const projects = new Map(data.projects.map((p) => [p.id, { name: p.name, color: p.color }]));
  const mine = ctx.employeeId ? data.tasks.filter((t) => t.assigneeIds.includes(ctx.employeeId!)) : [];
  const open = mine.filter((t) => t.status !== "completed");
  const recentCutoff = addDays(today, -14);
  const doneRecently = mine
    .filter((t) => t.status === "completed" && (t.completedAt ?? t.updatedAt).slice(0, 10) >= recentCutoff)
    .sort((a, b) => ((b.completedAt ?? b.updatedAt) > (a.completedAt ?? a.updatedAt) ? 1 : -1));

  const toCard = (t: (typeof mine)[number]): MyTask & { score: number } => {
    const share = remainingShare(t);
    const u = taskUrgency(t, today, workingDays, share);
    return {
      id: t.id,
      title: t.title,
      status: t.status,
      priority: t.priority,
      progress: t.status === "completed" ? 100 : t.progress,
      estimatedHours: t.estimatedHours,
      remainingHours: round1(share),
      dueLabel: t.dueDate ? formatDate(t.dueDate, { weekday: "short", month: "short", day: "numeric" }) : null,
      project: t.projectId ? (projects.get(t.projectId) ?? null) : null,
      level: t.status === "completed" ? 1 : u.level,
      reasons: u.reasons,
      expectedProgress: u.expectedProgress,
      hoursPerDayNeeded: u.hoursPerDayNeeded,
      shared: t.assigneeIds.length,
      score: u.score,
    };
  };

  const cards = open.map(toCard).sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  const byLevel = new Map(LEVELS.map((l) => [l, cards.filter((c) => c.level === l)]));

  // Hours-weighted overall progress across open tasks (your share of each).
  const totalEst = open.reduce((s, t) => s + t.estimatedHours / Math.max(t.assigneeIds.length, 1), 0);
  const totalLeft = open.reduce((s, t) => s + remainingShare(t), 0);
  const overallPct = totalEst > 0 ? Math.round(((totalEst - totalLeft) / totalEst) * 100) : 0;
  const attention = (byLevel.get(5)?.length ?? 0) + (byLevel.get(4)?.length ?? 0);

  return (
    <div>
      <PageHeader
        title={`Hi ${firstName}, here's your work`}
        description="Everything assigned to you, most urgent first. Colours go from green (plenty of time) to red (act now), based on the deadline, the priority and whether progress is keeping pace."
      />

      <div className="mb-5 grid grid-cols-3 gap-2 sm:gap-3">
        <Card className="p-3 sm:p-4">
          <p className="flex items-center gap-2 text-[11px] font-medium text-muted sm:text-xs"><Target className="hidden h-4 w-4 sm:block" aria-hidden="true" /> Overall progress</p>
          <p className="mt-1 text-xl font-semibold sm:text-2xl tabular">{overallPct}%</p>
          <div className="mt-2 h-2 rounded-full bg-surface-3" role="progressbar" aria-valuenow={overallPct} aria-valuemin={0} aria-valuemax={100} aria-label="Overall progress">
            <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(overallPct, open.length ? 2 : 0)}%` }} />
          </div>
          <p className="mt-2 hidden text-xs text-muted sm:block">{formatHours(round1(totalLeft))} left across {open.length} open {open.length === 1 ? "task" : "tasks"}</p>
        </Card>
        <Card className="p-3 sm:p-4">
          <p className="flex items-center gap-2 text-[11px] font-medium text-muted sm:text-xs"><ClipboardList className="hidden h-4 w-4 sm:block" aria-hidden="true" /> Needs attention</p>
          <p className={cn("mt-1 text-xl font-semibold sm:text-2xl tabular", attention ? "text-urg-5-ink" : "text-urg-1-ink")}>{attention}</p>
          <p className="mt-2 hidden text-xs text-muted sm:block">
            {attention ? `${byLevel.get(5)!.length} to act on now, ${byLevel.get(4)!.length} due soon` : "Nothing pressing right now"}
          </p>
        </Card>
        <Card className="p-3 sm:p-4">
          <p className="flex items-center gap-2 text-[11px] font-medium text-muted sm:text-xs"><Gauge className="hidden h-4 w-4 sm:block" aria-hidden="true" /> Your next 7 days</p>
          {me ? (
            <>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xl font-semibold tabular sm:text-2xl">
                {me.workload.week.workloadPct}% <WorkloadBadge status={me.workload.week.status} className="hidden sm:inline-flex" />
              </p>
              <p className="mt-2 hidden text-xs text-muted sm:block">
                {formatHours(me.workload.week.demandHours)} scheduled of {formatHours(me.workload.week.capacityHours)} available
              </p>
            </>
          ) : (
            <p className="mt-2 text-sm text-muted">Not available</p>
          )}
        </Card>
      </div>

      {/* Legend + counts, doubles as jump links */}
      <nav aria-label="Urgency levels" className="mb-5 flex flex-wrap gap-2" data-tour="urgency-legend">
        {LEVELS.map((l) => (
          <a
            key={l}
            href={`#urgency-${l}`}
            title={URGENCY_META[l].description}
            className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold", URGENCY_CLS[l].soft, URGENCY_CLS[l].ink)}
          >
            <span aria-hidden="true">{URGENCY_META[l].icon}</span>
            {URGENCY_META[l].label}
            <span className="tabular rounded-full bg-surface/70 px-1.5">{byLevel.get(l)!.length}</span>
          </a>
        ))}
      </nav>

      <LinkTabs
        tabs={[
          { key: "todo", label: "To do", href: "/my-work", badge: open.length },
          { key: "done", label: "Done recently", href: "/my-work?show=done", badge: doneRecently.length },
        ]}
        active={show}
      />

      {show === "todo" ? (
        open.length === 0 ? (
          <Card>
            <EmptyState icon={PartyPopper} title="You're all caught up" description="No open tasks are assigned to you. New assignments will show up here." />
          </Card>
        ) : (
          <div className="space-y-6">
            {LEVELS.filter((l) => byLevel.get(l)!.length > 0).map((l) => (
              <section key={l} id={`urgency-${l}`} aria-labelledby={`urgency-${l}-h`} className="scroll-mt-20">
                <h2 id={`urgency-${l}-h`} className="mb-2 flex items-center gap-2 text-sm font-semibold">
                  <span className={cn("h-2.5 w-2.5 rounded-full", URGENCY_CLS[l].dot)} aria-hidden="true" />
                  {URGENCY_META[l].label}
                  <span className="font-normal text-muted">· {byLevel.get(l)!.length}</span>
                  <span className="hidden text-xs font-normal text-subtle sm:inline">{URGENCY_META[l].description}</span>
                </h2>
                <ul className="space-y-2.5">
                  {byLevel.get(l)!.map((c) => (
                    <MyTaskCard key={c.id} task={c} />
                  ))}
                </ul>
              </section>
            ))}
            <p className="text-xs text-muted">
              The thin marker on a progress bar shows roughly where you&apos;d be if the work were spread evenly up to the deadline. It&apos;s a planning guide, not a judgement.
              Stuck on something? Set it to &ldquo;Waiting on someone&rdquo; or leave a comment on the task so your manager knows.
            </p>
          </div>
        )
      ) : doneRecently.length === 0 ? (
        <Card>
          <EmptyState icon={CheckCircle2} title="Nothing completed in the last 14 days" description="Tasks you mark as done will appear here." />
        </Card>
      ) : (
        <ul className="space-y-2.5">
          {doneRecently.map((t) => (
            <MyTaskCard key={t.id} task={toCard(t)} />
          ))}
        </ul>
      )}
    </div>
  );
}
