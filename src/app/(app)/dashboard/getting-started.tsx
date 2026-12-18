import Link from "@/components/workspace";
import { Building2, CheckCircle2, ClipboardList, FolderKanban, Rocket, UserPlus, UsersRound } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function GettingStarted({
  hasDepartments,
  employeeCount,
  hasProjects,
  hasTasks,
  hasAssigned,
  welcome,
}: {
  hasDepartments: boolean;
  employeeCount: number;
  hasProjects: boolean;
  hasTasks: boolean;
  hasAssigned: boolean;
  welcome: boolean;
}) {
  const steps = [
    { done: hasDepartments, title: "Create departments", body: "Group people by team so you can compare workload across the business.", href: "/settings/departments", icon: Building2, cta: "Add departments" },
    { done: employeeCount > 1, title: "Add your employees", body: "Set each person's weekly working hours — workload is measured against them.", href: "/employees?new=1", icon: UserPlus, cta: "Add employees" },
    { done: hasProjects, title: "Create a project", body: "Optional: organise related tasks to track project progress and risk.", href: "/projects?new=1", icon: FolderKanban, cta: "New project" },
    { done: hasTasks && hasAssigned, title: "Add and assign tasks", body: "Give each task an estimate and a deadline. WorkloadIQ does the math.", href: "/tasks?new=1", icon: ClipboardList, cta: "Create a task" },
    { done: false, title: "Invite your team", body: "Let employees update their own task progress so workload stays accurate.", href: "/settings/members", icon: UsersRound, cta: "Invite people" },
  ];
  const completed = steps.filter((s) => s.done).length;
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-4 border-b border-border bg-gradient-to-r from-primary-soft to-transparent px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-white shadow-sm">
            <Rocket className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-semibold">{welcome ? "Your workspace is ready" : "Finish setting up WorkloadIQ"}</h2>
            <p className="text-sm text-muted">Workload insights appear as soon as you have people and tasks with estimates. No sample numbers — only your real data.</p>
          </div>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-xs text-muted">{completed} of {steps.length} complete</p>
          <div className="mt-1.5 h-1.5 w-40 rounded-full bg-surface-3">
            <div className="h-1.5 rounded-full bg-primary transition-all" style={{ width: `${(completed / steps.length) * 100}%` }} />
          </div>
        </div>
      </div>
      <ol className="grid divide-y divide-border md:grid-cols-5 md:divide-x md:divide-y-0">
        {steps.map((s, i) => (
          <li key={s.title} className="flex flex-col p-5">
            <div className="mb-3 flex items-center gap-2">
              {s.done ? (
                <CheckCircle2 className="h-5 w-5 text-st-low" />
              ) : (
                <span className="flex h-5 w-5 items-center justify-center rounded-full border border-border-strong text-[11px] font-semibold text-muted">{i + 1}</span>
              )}
              <s.icon className="h-4 w-4 text-subtle" />
            </div>
            <p className={cn("text-sm font-semibold", s.done && "text-muted line-through decoration-1")}>{s.title}</p>
            <p className="mt-1 flex-1 text-[13px] text-muted">{s.body}</p>
            {!s.done && (
              <Link href={s.href} className="mt-3 text-[13px] font-medium text-primary hover:underline">
                {s.cta} →
              </Link>
            )}
          </li>
        ))}
      </ol>
    </Card>
  );
}
