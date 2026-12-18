import type { Metadata } from "next";
import { Construction, Info } from "lucide-react";
import { requireManager, hasFeature } from "@/lib/data/context";
import { loadCompanyData } from "@/lib/data/company-data";
import { quickInsights } from "@/lib/ai/context";
import { features } from "@/lib/env";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { UpgradeGate } from "@/components/billing/upgrade";
import { cn } from "@/lib/utils";
import { Chat } from "./chat";

export const metadata: Metadata = { title: "Intelligence" };

const TONE = {
  red: "bg-st-over",
  orange: "bg-st-high",
  green: "bg-st-low",
  blue: "bg-st-healthy",
} as const;

export default async function IntelligencePage() {
  const ctx = await requireManager();
  if (!hasFeature(ctx, "ai_assistant")) {
    return (
      <div>
        <PageHeader title="WorkloadIQ Intelligence" />
        <UpgradeGate feature="ai_assistant" isOwner={ctx.role === "owner"} />
      </div>
    );
  }
  const data = await loadCompanyData(ctx);
  const insights = quickInsights(data);
  const configured = features.ai();

  return (
    <div>
      <PageHeader
        title="WorkloadIQ Intelligence"
        description="Insights about workload, capacity and deadlines, based only on this workspace's data."
      />
      <div className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-primary/25 bg-primary-soft px-4 py-3 text-sm">
        <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-white">Beta · Free</span>
        <span className="text-fg">Intelligence is under development and free on every plan while we build it. It isn&apos;t part of any paid plan, so you&apos;re never charged for it.</span>
      </div>
      <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
        <div className="min-w-0">
          {configured ? (
            <Chat companyName={ctx.company.name} />
          ) : (
            <Card>
              <CardBody className="flex gap-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                  <Construction className="h-5 w-5" />
                </span>
                <div className="text-sm">
                  <p className="font-semibold">Asking questions is coming soon</p>
                  <p className="mt-1 text-muted">
                    We&apos;re still building the part of Intelligence where you ask questions about your team in plain language. Until then, the key insights on this page are calculated directly from your data and are free to use.
                  </p>
                </div>
              </CardBody>
            </Card>
          )}
        </div>
        <Card className="self-start">
          <CardHeader title="Key insights right now" description="Calculated from live data — no AI involved" />
          <CardBody className="space-y-3 pt-0">
            {insights.length === 0 && <p className="text-sm text-muted">Add employees and tasks to see insights.</p>}
            {insights.map((x) => (
              <div key={x.title} className="flex gap-3">
                <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", TONE[x.tone])} aria-hidden="true" />
                <div>
                  <p className="text-sm font-medium">{x.title}</p>
                  <p className="text-xs text-muted">{x.detail}</p>
                </div>
              </div>
            ))}
            <p className="flex gap-1.5 border-t border-border pt-3 text-xs text-subtle">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Intelligence never makes employment decisions or rates individual performance, and never changes your data.
            </p>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
