import { seatsUsed } from "@/lib/data/seats";
import type { Metadata } from "next";
import { Users } from "lucide-react";
import { requireManager, isAdminRole } from "@/lib/data/context";
import { loadCompanyData } from "@/lib/data/company-data";
import { buildTeamRows } from "@/lib/data/rows";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { TeamWorkloadTable } from "@/components/workload/team-table";
import { StatusLegend } from "@/components/workload/workload-badge";
import { AddEmployeeButton } from "./add-employee-button";

export const metadata: Metadata = { title: "Employees" };

export default async function EmployeesPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const ctx = await requireManager();
  const sp = await searchParams;
  const data = await loadCompanyData(ctx);
  const rows = buildTeamRows(data);
  const active = await seatsUsed(ctx.company.id);
  const canAdd = isAdminRole(ctx.role);
  const seatInfo = `${active} of ${ctx.subscription.seat_limit} active seats used on your ${ctx.company.is_demo ? "demo" : ctx.plan.name} plan (owners are free).`;
  const t = ctx.engineSettings;

  const addButton = canAdd ? (
    <AddEmployeeButton
      departments={data.departments}
      skills={data.skills}
      defaultWeeklyHours={Number(ctx.settings.default_weekly_hours)}
      seatInfo={seatInfo}
      autoOpen={sp.new === "1"}
      atLimit={active >= ctx.subscription.seat_limit}
    />
  ) : null;

  return (
    <div>
      <PageHeader title="Employees" description={`${rows.length} people · ${seatInfo}`} actions={addButton} />
      <Card>
        {rows.length === 0 ? (
          <EmptyState
            icon={Users}
            title="Add your first employee"
            description="Add the people whose workload you want to understand. Set their weekly hours so WorkloadIQ can measure capacity accurately."
            action={addButton}
          />
        ) : (
          <div className="pt-5">
            <div className="px-5 pb-4">
              <StatusLegend thresholds={{ healthy: t.thresholdHealthy, high: t.thresholdHigh, overloaded: t.thresholdOverloaded }} />
            </div>
            <TeamWorkloadTable rows={rows} departments={data.departments} overloadAt={t.thresholdOverloaded} />
          </div>
        )}
      </Card>
    </div>
  );
}
