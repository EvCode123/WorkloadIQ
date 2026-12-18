import type { Metadata } from "next";
import { requireManager, isAdminRole, hasFeature } from "@/lib/data/context";
import { WorkloadSettingsForm } from "../forms";

export const metadata: Metadata = { title: "Workload rules" };

export default async function WorkloadSettingsPage() {
  const ctx = await requireManager();
  const canEdit = isAdminRole(ctx.role);
  const custom = hasFeature(ctx, "custom_thresholds");
  const s = ctx.settings;
  return (
    <div className="max-w-3xl space-y-3">
      {!canEdit && <p className="text-sm text-muted">Only owners and administrators can change these rules.</p>}
      <WorkloadSettingsForm
        canEdit={canEdit}
        customAllowed={custom}
        settings={{ ...s, default_weekly_hours: Number(s.default_weekly_hours), working_days: s.working_days.map(Number) }}
      />
    </div>
  );
}
