import { NextResponse, type NextRequest } from "next/server";
import { createHash, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchCompanyData, recordWorkloadSnapshots } from "@/lib/data/company-data";
import { engineSettingsFrom } from "@/lib/data/context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function authorized(req: NextRequest): boolean {
  if (!env.cronSecret) return false;
  const header = req.headers.get("authorization") ?? "";
  const given = createHash("sha256").update(header).digest();
  const expected = createHash("sha256").update(`Bearer ${env.cronSecret}`).digest();
  return timingSafeEqual(given, expected);
}

/**
 * Daily job: deadline/overdue notifications and a workload snapshot for every
 * company (so history exists even for workspaces nobody opened today).
 * Protected by CRON_SECRET; uses the service-role key.
 */
export async function GET(req: NextRequest) {
  if (!env.cronSecret) return NextResponse.json({ error: "CRON_SECRET is not configured." }, { status: 503 });
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY is not configured." }, { status: 503 });

  const started = Date.now();
  const { data: notified, error: notifyError } = await admin.rpc("generate_deadline_notifications");
  if (notifyError) console.error("[cron] notifications", notifyError.message);
  const { data: promosEnded, error: promoError } = await admin.rpc("expire_promotions");
  if (promoError) console.error("[cron] promotions", promoError.message);

  let companies = 0;
  let failures = 0;
  const pageSize = 200;
  for (let from = 0; ; from += pageSize) {
    const { data: rows, error } = await admin
      .from("companies")
      .select("id, timezone, company_settings(*)")
      .order("created_at")
      .range(from, from + pageSize - 1);
    if (error) {
      console.error("[cron] companies", error.message);
      break;
    }
    for (const c of rows ?? []) {
      const settings = Array.isArray(c.company_settings) ? c.company_settings[0] : c.company_settings;
      if (!settings) continue;
      try {
        const data = await fetchCompanyData(admin, c, engineSettingsFrom(settings));
        await recordWorkloadSnapshots(c.id, data, admin);
        companies++;
      } catch (e) {
        failures++;
        console.error("[cron] snapshot failed for a company", e instanceof Error ? e.message : e);
      }
    }
    if (!rows || rows.length < pageSize) break;
  }

  return NextResponse.json({ notifications: notified ?? 0, promotionsEnded: promosEnded ?? 0, snapshots: companies, failures, ms: Date.now() - started });
}
