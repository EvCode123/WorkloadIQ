import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { AppContext } from "./context";
import type { ReportFilters, SnapshotLite } from "@/lib/reports";

export async function loadSnapshots(ctx: AppContext, f: ReportFilters): Promise<SnapshotLite[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("workload_snapshots")
    .select("employee_id, snapshot_date, capacity_hours, demand_hours, workload_pct")
    .eq("company_id", ctx.company.id)
    .gte("snapshot_date", f.from)
    .lte("snapshot_date", f.to)
    .limit(50000);
  return (data ?? []).map((s) => ({ ...s, capacity_hours: Number(s.capacity_hours), demand_hours: Number(s.demand_hours), workload_pct: Number(s.workload_pct) }));
}
