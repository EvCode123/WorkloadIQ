"use client";
import { useMemo, useState } from "react";
import Link from "@/components/workspace";
import { ArrowDown, ArrowUp, ArrowUpDown, Search, Users } from "lucide-react";
import type { WorkloadStatus } from "@/lib/workload/engine";
import { Avatar } from "@/components/ui/avatar";
import { Input, Select } from "@/components/ui/input";
import { InfoTip } from "@/components/ui/tooltip";
import { EmptyState } from "@/components/ui/empty-state";
import { STATUS_META, WorkloadBadge, WorkloadBar } from "./workload-badge";
import { cn, formatHours } from "@/lib/utils";

export interface TeamRow {
  id: string;
  name: string;
  jobTitle: string | null;
  department: string | null;
  departmentId: string | null;
  departmentIds: string[];
  activeTasks: number;
  overdueTasks: number;
  remainingHours: number;
  weeklyHours: number;
  availableHours: number;
  capacityHours: number;
  demandHours: number;
  pct: number;
  status: WorkloadStatus;
  inactive: boolean;
  onTimeOff: boolean;
}

type SortKey = "name" | "department" | "activeTasks" | "remainingHours" | "availableHours" | "pct";

export function TeamWorkloadTable({
  rows,
  departments,
  overloadAt,
  compact,
}: {
  rows: TeamRow[];
  departments: { id: string; name: string }[];
  overloadAt: number;
  compact?: boolean;
}) {
  const [q, setQ] = useState("");
  const [dept, setDept] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "pct", dir: -1 });

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return rows
      .filter((r) => (!term || r.name.toLowerCase().includes(term) || (r.jobTitle ?? "").toLowerCase().includes(term)))
      .filter((r) => !dept || (dept === "none" ? r.departmentIds.length === 0 : r.departmentIds.includes(dept)))
      .filter((r) => !status || r.status === status)
      .sort((a, b) => {
        const av = a[sort.key] ?? "";
        const bv = b[sort.key] ?? "";
        if (typeof av === "number" && typeof bv === "number") return (av - bv) * sort.dir;
        return String(av).localeCompare(String(bv)) * sort.dir;
      });
  }, [rows, q, dept, status, sort]);

  function header(key: SortKey, label: string, className?: string, tip?: string) {
    const active = sort.key === key;
    return (
      <th scope="col" className={cn("px-4 py-2.5 text-left text-xs font-medium text-muted", className)} aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
        <span className="inline-flex items-center gap-1">
          <button
            type="button"
            className="inline-flex items-center gap-1 hover:text-fg"
            onClick={() => setSort((s) => ({ key, dir: s.key === key ? ((s.dir * -1) as 1 | -1) : key === "name" || key === "department" ? 1 : -1 }))}
          >
            {label}
            {active ? sort.dir === 1 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" /> : <ArrowUpDown className="h-3 w-3 opacity-40" />}
          </button>
          {tip && <InfoTip text={tip} />}
        </span>
      </th>
    );
  }

  return (
    <div data-tour="team-table">
      <div className="flex flex-col gap-2 border-b border-border px-5 pb-4 sm:flex-row sm:items-center">
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people or titles" className="pl-9" aria-label="Search team" />
        </div>
        <div className="flex gap-2">
          <Select value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Filter by department" className="sm:w-44">
            <option value="">All departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
            <option value="none">No department</option>
          </Select>
          <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by workload status" className="sm:w-40">
            <option value="">All statuses</option>
            {(Object.keys(STATUS_META) as WorkloadStatus[]).map((s) => (
              <option key={s} value={s}>{STATUS_META[s].label}</option>
            ))}
          </Select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={Users} title="No matching people" description="Try a different search or filter." compact />
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[860px]">
              <thead className="bg-surface-2">
                <tr>
                  {header("name", "Employee", "pl-5")}
                  {header("department", "Department")}
                  {header("activeTasks", "Active tasks", "text-right")}
                  {header("remainingHours", "Remaining", undefined, "Total estimated hours left on all of this person's unfinished tasks (shared tasks split evenly).")}
                  {header("availableHours", "Weekly hours", undefined, "Contracted weekly hours, and hours still free over the next 7 days after scheduled work.")}
                  {header("pct", "Workload", "w-[220px]", "Scheduled work over the next 7 days ÷ available hours in the same period. Work is spread across the days up to each task's deadline; overdue work counts now.")}
                  <th scope="col" className="px-4 py-2.5 pr-5 text-left text-xs font-medium text-muted">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((r) => (
                  <tr key={r.id} className="group transition-colors hover:bg-surface-2">
                    <td className="py-3 pl-5 pr-4">
                      <Link href={`/employees/${r.id}`} className="flex items-center gap-3">
                        <Avatar name={r.name} size={34} />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium text-fg group-hover:text-primary">{r.name}</span>
                          <span className="block truncate text-xs text-muted">{r.jobTitle ?? "No title"}</span>
                        </span>
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-sm text-muted">{r.department ?? "—"}</td>
                    <td className="px-4 py-3 text-right text-sm tabular">
                      {r.activeTasks}
                      {r.overdueTasks > 0 && <span className="ml-1.5 text-xs text-st-over-ink">({r.overdueTasks} overdue)</span>}
                    </td>
                    <td className="px-4 py-3 text-sm tabular">{formatHours(r.remainingHours)}</td>
                    <td className="px-4 py-3 text-sm tabular">
                      {formatHours(r.weeklyHours)}
                      <span className="ml-1 text-xs text-muted">· {formatHours(r.availableHours)} free</span>
                    </td>
                    <td className="px-4 py-3">
                      {r.inactive ? <span className="text-xs text-subtle">Inactive</span> : <WorkloadBar pct={r.pct} status={r.status} thresholdOverloaded={overloadAt} />}
                    </td>
                    <td className="px-4 py-3 pr-5">
                      <div className="flex items-center gap-1.5">
                        {!r.inactive && <WorkloadBadge status={r.status} />}
                        {r.onTimeOff && <span className="rounded-full bg-surface-3 px-2 py-0.5 text-[11px] text-muted">Time off</span>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* Mobile cards */}
          <ul className="divide-y divide-border md:hidden">
            {filtered.slice(0, compact ? 8 : undefined).map((r) => (
              <li key={r.id}>
                <Link href={`/employees/${r.id}`} className="block px-5 py-4">
                  <div className="flex items-center gap-3">
                    <Avatar name={r.name} size={36} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{r.name}</p>
                      <p className="truncate text-xs text-muted">
                        {r.jobTitle ?? "No title"}
                        {r.department ? ` · ${r.department}` : ""}
                      </p>
                    </div>
                    {!r.inactive && <WorkloadBadge status={r.status} />}
                  </div>
                  {!r.inactive && <WorkloadBar className="mt-3" pct={r.pct} status={r.status} thresholdOverloaded={overloadAt} />}
                  <div className="mt-2 flex gap-4 text-xs text-muted">
                    <span>{r.activeTasks} active</span>
                    <span>{formatHours(r.remainingHours)} remaining</span>
                    <span>{formatHours(r.availableHours)} free / {formatHours(r.weeklyHours)}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
