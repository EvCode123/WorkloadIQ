"use client";
import { useAppRouter as useRouter } from "@/components/workspace";
import { useTransition } from "react";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Spinner } from "@/components/ui/button";

function iso(d: Date) {
  return d.toISOString().slice(0, 10);
}

export function ReportFiltersBar({
  report,
  from,
  to,
  dept,
  employee,
  departments,
  employees,
}: {
  report: string;
  from: string;
  to: string;
  dept: string;
  employee: string;
  departments: { id: string; name: string }[];
  employees: { id: string; name: string; departmentId: string | null }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();

  function go(next: Partial<{ from: string; to: string; dept: string; employee: string }>) {
    const v = { from, to, dept, employee, ...next };
    const p = new URLSearchParams({ report, from: v.from, to: v.to });
    if (v.dept) p.set("dept", v.dept);
    if (v.employee) p.set("employee", v.employee);
    start(() => router.push(`/reports?${p.toString()}`, { scroll: false }));
  }

  function preset(days: number) {
    const end = new Date(to + "T00:00:00Z");
    const startD = new Date(end);
    startD.setUTCDate(startD.getUTCDate() - (days - 1));
    go({ from: iso(startD), to: iso(end) });
  }

  const visibleEmployees = dept ? employees.filter((e) => e.departmentId === dept) : employees;

  return (
    <Card className="flex flex-wrap items-end gap-3 p-3">
      <label className="flex flex-col text-xs font-medium text-muted">
        From
        <Input type="date" value={from} max={to} onChange={(e) => e.target.value && go({ from: e.target.value })} className="mt-1 w-[150px]" />
      </label>
      <label className="flex flex-col text-xs font-medium text-muted">
        To
        <Input type="date" value={to} min={from} onChange={(e) => e.target.value && go({ to: e.target.value })} className="mt-1 w-[150px]" />
      </label>
      <div className="flex gap-1 pb-0.5">
        {[7, 30, 90].map((d) => (
          <button key={d} type="button" onClick={() => preset(d)} className="rounded-md px-2 py-1.5 text-xs font-medium text-muted hover:bg-surface-3 hover:text-fg">
            {d}d
          </button>
        ))}
      </div>
      <label className="flex flex-col text-xs font-medium text-muted">
        Department
        <Select value={dept} onChange={(e) => go({ dept: e.target.value, employee: "" })} className="mt-1 w-auto min-w-[150px]">
          <option value="">All departments</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </Select>
      </label>
      <label className="flex flex-col text-xs font-medium text-muted">
        Employee
        <Select value={employee} onChange={(e) => go({ employee: e.target.value })} className="mt-1 w-auto min-w-[150px]">
          <option value="">Everyone</option>
          {visibleEmployees.map((e) => (
            <option key={e.id} value={e.id}>{e.name}</option>
          ))}
        </Select>
      </label>
      {pending && <Spinner className="mb-2 h-4 w-4 text-muted" />}
    </Card>
  );
}
