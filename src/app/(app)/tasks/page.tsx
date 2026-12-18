import type { Metadata } from "next";
import { ListChecks } from "lucide-react";
import { requireContext, isManagerRole, hasFeature } from "@/lib/data/context";
import { loadCompanyData } from "@/lib/data/company-data";
import { buildTaskFormOptions, buildTaskRows } from "@/lib/data/rows";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { NewTaskButton } from "@/components/forms/task-buttons";
import { TaskBoard } from "./task-board";

export const metadata: Metadata = { title: "Tasks" };

export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<{ new?: string; employee?: string; status?: string; project?: string; view?: string }>;
}) {
  const ctx = await requireContext();
  const sp = await searchParams;
  const data = await loadCompanyData(ctx);
  const rows = buildTaskRows(data);
  const manager = isManagerRole(ctx.role);
  const options = { ...buildTaskFormOptions(data), smartDistribution: hasFeature(ctx, "smart_distribution") };

  const newButton = manager ? <NewTaskButton options={options} autoOpen={sp.new === "1"} /> : null;
  const open = rows.filter((r) => r.status !== "completed").length;
  const overdue = rows.filter((r) => r.overdue).length;

  return (
    <div>
      <PageHeader
        title={manager ? "Tasks" : "My tasks"}
        description={
          rows.length === 0
            ? undefined
            : `${open} open · ${overdue} overdue · ${rows.length - open} completed${manager ? "" : " — update your progress so your manager sees an accurate workload."}`
        }
        actions={newButton}
      />
      {rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={ListChecks}
            title={manager ? "No tasks yet" : "Nothing assigned to you"}
            description={
              manager
                ? data.employees.length === 0
                  ? "Add employees first, then create tasks with estimates and deadlines to see workload."
                  : "Create a task with an estimate and a deadline. WorkloadIQ spreads the remaining hours across the days until it's due."
                : "When a manager assigns work to you, it will show up here."
            }
            action={manager ? <NewTaskButton options={options} /> : null}
          />
        </Card>
      ) : (
        <TaskBoard
          rows={rows}
          canManage={manager}
          myEmployeeId={ctx.employeeId}
          people={data.employees.map((e) => ({ id: e.id, name: e.fullName }))}
          projects={data.projects.map((p) => ({ id: p.id, name: p.name }))}
          today={data.today}
          warningDays={ctx.settings.deadline_warning_days}
          initial={{ employee: sp.employee, status: sp.status, project: sp.project, view: sp.view === "board" ? "board" : "list" }}
        />
      )}
    </div>
  );
}
