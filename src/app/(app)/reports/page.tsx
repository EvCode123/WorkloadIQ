import type { Metadata } from "next";
import Link from "@/components/workspace";
import { Download, Lock } from "lucide-react";
import { requireManager, hasFeature } from "@/lib/data/context";
import { loadCompanyData } from "@/lib/data/company-data";
import { loadSnapshots } from "@/lib/data/report-data";
import { REPORTS, computeReport, parseFilters, type ReportKey } from "@/lib/reports";
import { minimumPlanFor } from "@/lib/plans";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { buttonClasses } from "@/components/ui/button";
import { UpgradeGate } from "@/components/billing/upgrade";
import { ForecastChart, GroupedBars, TrendChart } from "@/components/charts/charts";
import { cn } from "@/lib/utils";
import { ReportFiltersBar } from "./filters";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireManager();
  const sp = await searchParams;
  const data = await loadCompanyData(ctx);
  const key: ReportKey = REPORTS.find((r) => r.key === sp.report)?.key ?? "employees";
  const meta = REPORTS.find((r) => r.key === key)!;
  const f = parseFilters(sp, data.today);
  const allowed = hasFeature(ctx, meta.feature);
  const canExport = hasFeature(ctx, "csv_export");

  const qs = (extra: Record<string, string>) => {
    const p = new URLSearchParams();
    p.set("from", f.from);
    p.set("to", f.to);
    if (f.departmentId) p.set("dept", f.departmentId);
    if (f.employeeId) p.set("employee", f.employeeId);
    for (const [k, v] of Object.entries(extra)) p.set(k, v);
    return p.toString();
  };

  const result = allowed
    ? computeReport(key, data, f, key === "trends" ? await loadSnapshots(ctx, f) : [], ctx.engineSettings.thresholdOverloaded)
    : null;

  return (
    <div>
      <PageHeader
        title="Reports"
        description="Workload, delivery and capacity reports from your live data. Filter by date range, department or person, and export to CSV."
        actions={
          allowed && result ? (
            canExport ? (
              <a href={`${ctx.base}/api/reports/export?${qs({ report: key })}`} className={buttonClasses("secondary")} download>
                <Download className="h-4 w-4" /> Export CSV
              </a>
            ) : (
              <Link href="/billing" className={buttonClasses("secondary")} title="CSV export is available on Starter and above">
                <Lock className="h-4 w-4" /> Export CSV
              </Link>
            )
          ) : null
        }
      />

      <div className="grid gap-5 lg:grid-cols-[220px_1fr]">
        <nav aria-label="Reports" className="flex gap-1 overflow-x-auto lg:flex-col">
          {REPORTS.map((r) => {
            const locked = !hasFeature(ctx, r.feature);
            return (
              <Link
                key={r.key}
                href={`/reports?${qs({ report: r.key })}`}
                className={cn(
                  "flex items-center justify-between gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm transition-colors",
                  r.key === key ? "bg-surface font-medium text-fg shadow-sm ring-1 ring-border" : "text-muted hover:bg-surface-3 hover:text-fg",
                )}
              >
                {r.label}
                {locked && <Lock className="h-3.5 w-3.5 text-subtle" />}
              </Link>
            );
          })}
        </nav>

        <div className="min-w-0 space-y-4">
          <ReportFiltersBar
            report={key}
            from={f.from}
            to={f.to}
            dept={f.departmentId ?? ""}
            employee={f.employeeId ?? ""}
            departments={data.departments}
            employees={data.employees.map((e) => ({ id: e.id, name: e.fullName, departmentId: e.departmentId }))}
          />

          {!allowed ? (
            <UpgradeGate feature={meta.feature} isOwner={ctx.role === "owner"} />
          ) : result!.rows.length === 0 ? (
            <Card>
              <EmptyState icon={Download} title="No data for these filters" description={result!.notes?.[0] ?? "Try a wider date range or remove a filter."} />
            </Card>
          ) : (
            <>
              {result!.totals && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {result!.totals.map((t) => (
                    <Card key={t.label} className="px-4 py-3">
                      <p className="text-xs text-muted">{t.label}</p>
                      <p className="tabular mt-0.5 text-xl font-semibold">{t.value}</p>
                    </Card>
                  ))}
                </div>
              )}
              {result!.chart && (
                <Card>
                  <CardBody>
                    {result!.chart.type === "bars" && <GroupedBars data={result!.chart.data} series={result!.chart.series} unit={result!.chart.unit} />}
                    {result!.chart.type === "trend" && (
                      <TrendChart data={result!.chart.data} series={result!.chart.series} referenceY={result!.chart.reference ? { value: result!.chart.reference, label: "Capacity" } : undefined} />
                    )}
                    {result!.chart.type === "forecast" && <ForecastChart data={result!.chart.data} />}
                  </CardBody>
                </Card>
              )}
              <Card className="overflow-hidden">
                <div className="max-h-[560px] overflow-auto scrollbar-thin">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 border-b border-border bg-surface-2 text-left text-xs text-muted">
                      <tr>
                        {result!.columns.map((c) => (
                          <th key={c.key} className={cn("whitespace-nowrap px-3 py-2.5 font-medium first:pl-4 last:pr-4", c.numeric && "text-right")}>
                            {c.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {result!.rows.map((row, i) => (
                        <tr key={i} className="hover:bg-surface-2">
                          {result!.columns.map((c) => (
                            <td key={c.key} className={cn("px-3 py-2 first:pl-4 last:pr-4", c.numeric ? "tabular text-right" : "max-w-[280px] truncate")}>
                              {row[c.key] ?? "—"}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
              {result!.notes?.map((n) => (
                <p key={n} className="text-xs text-subtle">{n}</p>
              ))}
              {!canExport && (
                <p className="text-xs text-subtle">
                  CSV export is available on the {minimumPlanFor("csv_export").name} plan and above.
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
