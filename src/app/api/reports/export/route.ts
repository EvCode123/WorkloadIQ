import { getAppContext, hasFeature, isManagerRole } from "@/lib/data/context";
import { loadCompanyData } from "@/lib/data/company-data";
import { loadSnapshots } from "@/lib/data/report-data";
import { REPORTS, computeReport, parseFilters, toCsv } from "@/lib/reports";

export async function GET(req: Request) {
  const ctx = await getAppContext();
  if (!ctx) return Response.json({ error: "Not authenticated" }, { status: 401 });
  if (!isManagerRole(ctx.role)) return Response.json({ error: "Reports are available to managers." }, { status: 403 });
  if (!hasFeature(ctx, "csv_export")) return Response.json({ error: "CSV export is available on the Starter plan and above." }, { status: 402 });

  const url = new URL(req.url);
  const report = REPORTS.find((r) => r.key === url.searchParams.get("report"));
  if (!report) return Response.json({ error: "Unknown report." }, { status: 400 });
  if (!hasFeature(ctx, report.feature)) return Response.json({ error: "This report isn't included in your plan." }, { status: 402 });

  const data = await loadCompanyData(ctx);
  const f = parseFilters(Object.fromEntries(url.searchParams), data.today);
  const snapshots = report.key === "trends" ? await loadSnapshots(ctx, f) : [];
  const result = computeReport(report.key, data, f, snapshots, ctx.engineSettings.thresholdOverloaded);
  const csv = "\uFEFF" + toCsv(result); // BOM so Excel reads UTF-8 names correctly
  const filename = `workloadiq-${report.key}-${f.from}-to-${f.to}.csv`;
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
