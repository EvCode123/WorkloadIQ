import type { Metadata } from "next";
import Link from "@/components/workspace";
import { AlertTriangle, FolderKanban, Users } from "lucide-react";
import { requireContext, isManagerRole } from "@/lib/data/context";
import { loadCompanyData } from "@/lib/data/company-data";
import { formatDate } from "@/lib/workload/dates";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { HEALTH_EXPLAINER, HealthBadge } from "@/components/workload/project-health";
import { EmptyState } from "@/components/ui/empty-state";
import { InfoTip } from "@/components/ui/tooltip";
import { NewProjectButton } from "@/components/forms/project-form";
import { formatHours } from "@/lib/utils";

export const metadata: Metadata = { title: "Projects" };


const STATUS_LABEL: Record<string, string> = {
  planning: "Planning",
  active: "Active",
  on_hold: "On hold",
  completed: "Completed",
  archived: "Archived",
};

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ new?: string; show?: string }> }) {
  const ctx = await requireContext();
  const sp = await searchParams;
  const data = await loadCompanyData(ctx);
  const manager = isManagerRole(ctx.role);
  const showArchived = sp.show === "archived";
  const byId = new Map(data.projects.map((p) => [p.id, p]));
  const deptName = new Map(data.departments.map((d) => [d.id, d.name]));
  const list = data.analysis.projects.filter((p) => (showArchived ? p.status === "archived" : p.status !== "archived"));
  const archivedCount = data.analysis.projects.filter((p) => p.status === "archived").length;
  const limit = ctx.subscription.status === "demo" ? null : ctx.subscription.project_limit;
  const used = data.projects.filter((p) => p.status !== "archived").length;

  const newButton = manager ? <NewProjectButton departments={data.departments} autoOpen={sp.new === "1"} /> : null;

  return (
    <div>
      <PageHeader
        title="Projects"
        description={
          <>
            Group related tasks to track progress, schedule health and effort.
            {limit != null && (
              <span className="ml-1 text-subtle">
                {used} of {limit} projects used on your plan.{" "}
                <Link href="/billing" className="text-primary hover:underline">Upgrade for unlimited</Link>
              </span>
            )}
            {!manager && <span className="ml-1 text-subtle">Figures include only tasks assigned to you.</span>}
          </>
        }
        actions={newButton}
      />

      {(archivedCount > 0 || showArchived) && (
        <div className="mb-4 flex gap-2 text-sm">
          <Link href="/projects" className={!showArchived ? "font-medium text-fg" : "text-muted hover:text-fg"}>Current</Link>
          <span className="text-subtle">·</span>
          <Link href="/projects?show=archived" className={showArchived ? "font-medium text-fg" : "text-muted hover:text-fg"}>
            Archived ({archivedCount})
          </Link>
        </div>
      )}

      {list.length === 0 ? (
        <Card>
          <EmptyState
            icon={FolderKanban}
            title={showArchived ? "No archived projects" : "No projects yet"}
            description={manager ? "Projects let you see progress, schedule risk and estimate accuracy for a body of work." : "Your managers haven't created any projects yet."}
            action={showArchived ? null : newButton}
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {list.map((p) => {
            const proj = byId.get(p.projectId);
            const dept = proj?.departmentId ? deptName.get(proj.departmentId) : null;
            return (
              <Link key={p.projectId} href={`/projects/${p.projectId}`} className="group">
                <Card className="h-full p-5 transition-shadow group-hover:shadow-md">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.color }} />
                        <h2 className="truncate font-semibold group-hover:text-primary">{p.name}</h2>
                      </div>
                      <p className="mt-0.5 text-xs text-muted">
                        {STATUS_LABEL[p.status] ?? p.status}
                        {dept ? ` · ${dept}` : ""}
                        {p.dueDate ? ` · Target ${formatDate(p.dueDate)}` : ""}
                      </p>
                    </div>
                    <HealthBadge health={p.health} />
                  </div>

                  <div className="mt-4">
                    <div className="mb-1.5 flex items-baseline justify-between text-xs">
                      <span className="text-muted">
                        {p.completedTasks}/{p.totalTasks} tasks done
                      </span>
                      <span className="tabular font-semibold">{p.progressPct}%</span>
                    </div>
                    <div className="relative h-2 overflow-hidden rounded-full bg-surface-3">
                      <div className="h-full rounded-full" style={{ width: `${p.progressPct}%`, background: p.color }} />
                      {p.expectedProgressPct != null && p.status !== "completed" && (
                        <span
                          className="absolute top-0 h-full w-0.5 bg-fg/60"
                          style={{ left: `${Math.min(100, p.expectedProgressPct)}%` }}
                          title={`Expected by now: ${p.expectedProgressPct}%`}
                        />
                      )}
                    </div>
                  </div>

                  <dl className="mt-4 grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <dt className="text-muted">Remaining</dt>
                      <dd className="tabular mt-0.5 font-semibold">{formatHours(p.remainingHours)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted">Overdue</dt>
                      <dd className={`tabular mt-0.5 font-semibold ${p.overdueTasks ? "text-st-over-ink" : ""}`}>
                        {p.overdueTasks > 0 && <AlertTriangle className="mr-1 inline h-3 w-3" />}
                        {p.overdueTasks}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">People</dt>
                      <dd className="tabular mt-0.5 font-semibold">
                        <Users className="mr-1 inline h-3 w-3 text-subtle" />
                        {p.contributors}
                      </dd>
                    </div>
                  </dl>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
      {list.length > 0 && (
        <p className="mt-4 flex items-center gap-1.5 text-xs text-subtle">
          Progress is weighted by estimated hours. The thin marker shows where the project should be by now given its dates.
          <InfoTip text={HEALTH_EXPLAINER} />
        </p>
      )}
    </div>
  );
}
