import type { Metadata } from "next";
import Link from "next/link";
import { PLANS, PLAN_ORDER } from "@/lib/plans";
import { PlanCard } from "@/components/billing/plan-card";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";

export const metadata: Metadata = { title: "Pricing" };

export default function PricingPage() {
  return (
    <div className="mx-auto max-w-6xl px-5 py-16 sm:py-20">
      <div className="text-center">
        <h1 className="text-4xl font-semibold tracking-tight text-fg">Simple pricing that grows with your team</h1>
        <p className="mx-auto mt-3 max-w-xl text-muted">Start free. Upgrade when you need more people, AI insights or advanced control. Change or cancel any time.</p>
      </div>
      <div className="mt-12 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {PLAN_ORDER.map((id) => (
          <PlanCard
            key={id}
            plan={PLANS[id]}
            highlight={id === "growth"}
            badge={id === "growth" ? <Badge tone="violet">Most popular</Badge> : undefined}
            action={
              <Link href={`/signup${id === "free" ? "" : `?next=${encodeURIComponent("/billing")}`}`} className={buttonClasses(id === "growth" ? "primary" : "secondary", "md", "w-full")}>
                {id === "free" ? "Start free" : `Choose ${PLANS[id].name}`}
              </Link>
            }
          />
        ))}
      </div>
      <p className="mt-6 text-center text-sm text-muted">
        Prices in USD per workspace, billed monthly through Stripe. Paid plans are chosen from Billing after you create your workspace.
      </p>
    </div>
  );
}
