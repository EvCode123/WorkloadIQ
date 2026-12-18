import type { Metadata } from "next";
import Link from "next/link";
import { BrainCircuit, Gift } from "lucide-react";
import { PLANS, PLAN_ORDER, PROMO_OFFER } from "@/lib/plans";
import { PlanCard } from "@/components/billing/plan-card";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";

export const metadata: Metadata = { title: "Pricing" };

export default function PricingPage() {
  return (
    <div className="mx-auto max-w-6xl px-5 py-16 sm:py-20">
      <div className="text-center">
        <h1 className="text-4xl font-semibold tracking-tight text-fg">Simple pricing that grows with your team</h1>
        <p className="mx-auto mt-3 max-w-xl text-muted">Start free. Upgrade when you need more people, smarter planning or advanced control. Change or cancel any time.</p>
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
      <div className="mx-auto mt-8 flex max-w-3xl flex-col gap-4 rounded-2xl border border-primary/40 bg-primary-soft/60 p-5 shadow-card sm:flex-row sm:items-center">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-white">
          <Gift className="h-5 w-5" />
        </span>
        <div className="flex-1 text-sm">
          <p className="font-semibold text-fg">Have a promo code?</p>
          <p className="mt-1 text-muted">
            Get the {PLANS[PROMO_OFFER.plan].name} plan free for {PROMO_OFFER.months} months. No card needed. Create your workspace, then enter the code on the Billing page. When the free period ends you move to the Free plan unless you choose to subscribe.
          </p>
        </div>
        <Link href={`/signup?next=${encodeURIComponent("/billing")}`} className={buttonClasses("primary", "md", "shrink-0")}>
          Redeem a code
        </Link>
      </div>
      <div className="mx-auto mt-4 flex max-w-3xl gap-4 rounded-2xl border border-border bg-surface p-5 shadow-card">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
          <BrainCircuit className="h-5 w-5" />
        </span>
        <div className="text-sm">
          <p className="flex flex-wrap items-center gap-2 font-semibold text-fg">
            WorkloadIQ Intelligence <Badge tone="violet">Beta · Free</Badge>
          </p>
          <p className="mt-1 text-muted">
            Intelligence is under development and free on every plan, including Free. It isn&apos;t part of any paid plan, so you&apos;re never charged for it.
          </p>
        </div>
      </div>
      <p className="mt-6 text-center text-sm text-muted">
        Prices in USD per workspace, billed monthly through Stripe. Paid plans are chosen from Billing after you create your workspace.
      </p>
    </div>
  );
}
