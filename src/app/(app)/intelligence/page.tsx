import type { Metadata } from "next";
import { Info, KeyRound } from "lucide-react";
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
        description="Ask questions about workload, capacity and deadlines. Answers are based only on this workspace's data, with the numbers shown so you can check them."
      />
      <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
        <div className="min-w-0">
          {configured ? (
            <Chat companyName={ctx.company.name} />
          ) : (
            <Card>
              <CardBody className="flex gap-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                  <KeyRound className="h-5 w-5" />
                </span>
                <div className="text-sm">
                  <p className="font-semibold">The AI assistant isn&apos;t connected yet</p>
                  <p className="mt-1 text-muted">
                    {ctx.role === "owner" || ctx.role === "admin"
                      ? "Set ANTHROPIC_API_KEY in the server environment (never in the browser) and restart the app to enable questions in plain language. Everything else in WorkloadIQ works without it — the insights on this page are calculated directly from your data."
                      : "Ask your workspace administrator to connect the AI service. The insights on this page are calculated directly from your data and are always available."}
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
