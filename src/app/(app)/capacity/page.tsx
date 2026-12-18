import type { Metadata } from "next";
import Link from "@/components/workspace";
import { CalendarRange, Plane } from "lucide-react";
import { requireManager } from "@/lib/data/context";
import { loadCompanyData } from "@/lib/data/company-data";
import { inDepartment, weeklyForecast, workloadStatus, timeOffDaySet, round1, type WorkloadStatus } from "@/lib/workload/engine";
import { addDays, formatDate, isoWeekday, startOfWeek, toDay } from "@/lib/workload/dates";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusLegend, STATUS_META } from "@/components/workload/workload-badge";
import { Avatar } from "@/components/ui/avatar";
import { cn, formatHours } from "@/lib/utils";

export const metadata: Metadata = { title: "Capacity planner" };

const ICON: Record<WorkloadStatus, string> = { low: "○", healthy: "◐", high: "◕", overloaded: "●" };

interface Cell {
  demand: number;
  capacity: number;
  pct: number;
  status: WorkloadStatus | null; // null = no available hours at all that week
  daysOff: number;
}

export default async function CapacityPage({ searchParams }: { searchParams: Promise<{ weeks?: string; dept?: string }> }) {
  const ctx = await requireManager();
  const sp = await searchParams;
  const weeks = sp.weeks === "12" ? 12 : 6;
  const data = await loadCompanyData(ctx);
  const t = ctx.engineSettings;
  const workingDays = new Set(t.workingDays);
  const deptFilter = data.departments.some((d) => d.id === sp.dept) ? sp.dept! : null;
  const people = data.analysis.employees
    .filter((e) => e.status === "active" && (!deptFilter || inDepartment(e, deptFilter)))
    .sort((a, b) => a.fullName.localeCompare(b.fullName));

  const href = (o: { weeks?: number; dept?: string | null }) => {
    const q = new URLSearchParams();
    const w = o.weeks ?? weeks;
    const d = o.dept === undefined ? deptFilter : o.dept;
    if (w !== 6) q.set("weeks", String(w));
    if (d) q.set("dept", d);
    const s = q.toString();
    return `/capacity${s ? `?${s}` : ""}`;
  };

  const header = (
    <PageHeader
      title="Capacity planner"
      description="Each person's scheduled hours against their available hours, week by week. Remaining work is spread over the working days up to each deadline, skipping time off, so you can see crunch weeks before they arrive."
      actions={<StatusLegend thresholds={{ healthy: t.thresholdHealthy, high: t.thresholdHigh, overloaded: t.thresholdOverloaded }} />}
    />
  );

  if (data.analysis.employees.filter((e) => e.status === "active").length === 0) {
    return (
      <div>
        {header}
        <Card>
          <EmptyState
            icon={CalendarRange}
            title="Nobody to plan for yet"
            description="Add employees with their weekly hours, then assign tasks with estimates and deadlines."
            action={<Link href="/employees?new=1" className="text-sm font-medium text-primary hover:underline">Add an employee</Link>}
          />
        </Card>
      </div>
    );
  }

  const monday = startOfWeek(data.today);
  const weekStarts = Array.from({ length: weeks }, (_, i) => addDays(monday, i * 7));
  const rows = people.map((e) => {
    const forecast = weeklyForecast(e, data.tasks, data.timeOff, data.today, t, weeks);
    const off = timeOffDaySet(e.id, data.timeOff);
    const todayN = toDay(data.today);
    const cells: Cell[] = forecast.map((f, i) => {
      const startN = i === 0 ? todayN : toDay(f.weekStart);
      let daysOff = 0;
      for (let d = startN; d <= toDay(f.weekStart) + 6; d++) if (off.has(d) && workingDays.has(isoWeekday(d))) daysOff++;
      return {
        demand: f.demandHours,
        capacity: f.capacityHours,
        pct: f.workloadPct,
        status: f.capacityHours > 0 ? workloadStatus(f.workloadPct, t) : null,
        daysOff,
      };
    });
    return { e, cells };
  });

  const totals = weekStarts.map((_, i) => {
    const demand = rows.reduce((a, r) => a + r.cells[i].demand, 0);
    const capacity = rows.reduce((a, r) => a + r.cells[i].capacity, 0);
    const pct = capacity > 0 ? Math.round((demand / capacity) * 100) : 0;
    return { demand: round1(demand), capacity: round1(capacity), pct, status: capacity > 0 ? workloadStatus(pct, t) : null, daysOff: 0 };
  });
  const crunch = rows.flatMap((r) => r.cells.map((c, i) => ({ r, c, i }))).filter((x) => x.c.status === "overloaded" && x.i > 0);

  const pill = (active: boolean) =>
    cn("rounded-md px-2 py-1 text-sm", active ? "bg-surface-3 font-medium text-fg" : "text-muted hover:text-fg");

  return (
    <div>
      {header}

      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex gap-1" aria-label="Range">
          <Link href={href({ weeks: 6 })} className={pill(weeks === 6)}>6 weeks</Link>
          <Link href={href({ weeks: 12 })} className={pill(weeks === 12)}>12 weeks</Link>
        </div>
        {data.departments.length > 0 && (
          <div className="flex flex-wrap gap-1" aria-label="Department">
            <Link href={href({ dept: null })} className={pill(!deptFilter)}>All departments</Link>
            {data.departments.map((d) => (
              <Link key={d.id} href={href({ dept: d.id })} className={pill(deptFilter === d.id)}>
                <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: d.color }} />
                {d.name}
              </Link>
            ))}
          </div>
        )}
      </div>

      {crunch.length > 0 && (
        <p className="mb-4 rounded-lg border border-border bg-st-over-soft px-4 py-2.5 text-sm text-st-over-ink">
          {crunch.length === 1 ? "1 upcoming person-week is" : `${crunch.length} upcoming person-weeks are`} over capacity. Moving a deadline, splitting a task or
          reassigning work now is easier than in the week itself.
        </p>
      )}

      {rows.length === 0 ? (
        <Card>
          <EmptyState icon={CalendarRange} title="No active employees in this department" description="Pick another department or show everyone." />
        </Card>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-separate border-spacing-0 text-sm" data-tour="capacity-grid">
            <caption className="sr-only">Workload percentage per person per week</caption>
            <thead className="text-left text-xs text-muted">
              <tr>
                <th scope="col" className="sticky left-0 z-10 border-b border-border bg-surface-2 px-4 py-2.5 font-medium">Person</th>
                {weekStarts.map((ws, i) => (
                  <th key={ws} scope="col" className="border-b border-border bg-surface-2 px-1.5 py-2.5 text-center font-medium">
                    {i === 0 ? "This week" : `Wk of ${formatDate(ws)}`}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ e, cells }) => (
                <tr key={e.id}>
                  <th scope="row" className="sticky left-0 z-10 border-b border-border bg-surface px-4 py-2 text-left font-normal">
                    <Link href={`/employees/${e.id}`} className="flex items-center gap-2 hover:text-primary">
                      <Avatar name={e.fullName} size={28} />
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{e.fullName}</span>
                        <span className="block truncate text-xs text-muted">{formatHours(e.weeklyHours)}/week</span>
                      </span>
                    </Link>
                  </th>
                  {cells.map((c, i) => (
                    <td key={i} className="border-b border-border px-1.5 py-1.5">
                      <HeatCell cell={c} label={`${e.fullName}, ${i === 0 ? "this week" : `week of ${formatDate(weekStarts[i])}`}`} />
                    </td>
                  ))}
                </tr>
              ))}
              <tr>
                <th scope="row" className="sticky left-0 z-10 bg-surface-2 px-4 py-2.5 text-left font-semibold">Team total</th>
                {totals.map((c, i) => (
                  <td key={i} className="bg-surface-2 px-1.5 py-1.5">
                    <HeatCell cell={c} label={`Team, ${i === 0 ? "this week" : `week of ${formatDate(weekStarts[i])}`}`} />
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </Card>
      )}
      <p className="mt-3 text-xs text-muted">
        &ldquo;This week&rdquo; counts from today. Overdue work is counted in the current week. Tasks without a deadline are spread over the next {t.noDeadlineHorizonDays} working days.
        Future weeks only include work that already exists, so they will fill up as new tasks are added.
      </p>
    </div>
  );
}

function HeatCell({ cell, label }: { cell: Cell; label: string }) {
  const detail = `${formatHours(cell.demand)} scheduled of ${formatHours(cell.capacity)} available${cell.daysOff ? ` · ${cell.daysOff} day${cell.daysOff === 1 ? "" : "s"} off` : ""}`;
  if (!cell.status) {
    return (
      <div className="flex h-12 flex-col items-center justify-center rounded-md bg-surface-3 text-xs text-muted" title={`${label}: ${detail}`}>
        <span className="flex items-center gap-1"><Plane className="h-3 w-3" aria-hidden="true" /> Away</span>
        {cell.demand > 0 && <span className="tabular">{formatHours(cell.demand)} due</span>}
        <span className="sr-only">{label}: {detail}</span>
      </div>
    );
  }
  const m = STATUS_META[cell.status];
  return (
    <div className={cn("flex h-12 flex-col items-center justify-center rounded-md", m.soft, m.ink)} title={`${label}: ${detail} (${m.label})`}>
      <span className="tabular flex items-center gap-1 text-sm font-semibold">
        <span aria-hidden="true" className="text-[10px]">{ICON[cell.status]}</span>
        {cell.pct}%
      </span>
      <span className="tabular flex items-center gap-1 text-[11px] opacity-80">
        {formatHours(cell.demand)}/{formatHours(cell.capacity)}
        {cell.daysOff > 0 && <Plane className="h-3 w-3" aria-label={`${cell.daysOff} days off`} />}
      </span>
      <span className="sr-only">{label}: {detail}, {m.label}</span>
    </div>
  );
}
