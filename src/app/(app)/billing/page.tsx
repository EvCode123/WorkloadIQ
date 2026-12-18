import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AlertTriangle, CheckCircle2, CreditCard, Gift, Info, Settings2 } from "lucide-react";
import { requireContext } from "@/lib/data/context";
import { createClient } from "@/lib/supabase/server";
import { PLANS, PLAN_ORDER, FEATURE_LABELS, ACTIVE_STATUSES, FREE_BETA_FEATURES, isFreeBetaFeature, type Feature } from "@/lib/plans";
import { billingSetupIssues, confirmCheckoutSession } from "@/lib/billing";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PlanCard } from "@/components/billing/plan-card";
import { PlanAction, SubscriptionActions } from "./actions";
import { PromoForm } from "./promo-form";

export const metadata: Metadata = { title: "Billing" };

const STATUS: Record<string, { label: string; tone: "green" | "orange" | "red" | "neutral" | "violet" }> = {
  active: { label: "Active", tone: "green" },
  trialing: { label: "Trial", tone: "green" },
  past_due: { label: "Payment past due", tone: "orange" },
  unpaid: { label: "Unpaid", tone: "red" },
  incomplete: { label: "Awaiting payment", tone: "orange" },
  paused: { label: "Paused", tone: "neutral" },
  demo: { label: "Demo", tone: "violet" },
  promo: { label: "Free with promo", tone: "green" },
};

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ checkout?: string; canceled?: string; promo?: string }> }) {
  const ctx = await requireContext();
  if (ctx.role !== "owner") redirect(`${ctx.base}/dashboard?denied=1`);
  const sp = await searchParams;
  const issues = billingSetupIssues();
  const configured = issues.length === 0;

  let checkoutResult: "synced" | "pending" | "invalid" | null = null;
  if (sp.checkout && configured && !ctx.company.is_demo) {
    checkoutResult = await confirmCheckoutSession(sp.checkout, ctx.company.id);
    // Show the confirmed plan on a clean URL.
    if (checkoutResult === "synced") redirect(`${ctx.base}/billing?checkout=done`);
  }
  if (sp.checkout === "done") checkoutResult = "synced";

  const supabase = await createClient();
  const [{ count: employees }, { count: projects }] = await Promise.all([
    supabase.from("employees").select("id", { count: "exact", head: true }).eq("company_id", ctx.company.id).eq("status", "active"),
    supabase.from("projects").select("id", { count: "exact", head: true }).eq("company_id", ctx.company.id).neq("status", "archived"),
  ]);
  const sub = ctx.subscription;
  const current = ctx.plan;
  const paidActive = Boolean(sub.stripe_subscription_id) && ACTIVE_STATUSES.has(sub.status) && sub.status !== "demo";
  const status = STATUS[sub.status] ?? { label: sub.status, tone: "neutral" as const };
  const fmt = (iso: string) => new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: ctx.company.timezone }).format(new Date(iso));
  const onPromo = sub.status === "promo" && Boolean(sub.current_period_end);
  const canRedeem = !ctx.company.is_demo && !paidActive && !onPromo;
  const promoPrefill = typeof sp.promo === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(sp.promo) ? sp.promo.toUpperCase() : "";
  const disabledReason = ctx.company.is_demo ? "Not available in demo" : !configured ? "Not available yet" : undefined;

  return (
    <div className="space-y-6">
      <PageHeader title="Billing" description="Your plan, usage and payment details. Payments are processed securely by Stripe." />

      {checkoutResult === "synced" && (
        <Banner tone="green" icon={CheckCircle2} title="Payment confirmed by Stripe">
          Your workspace is now on the {current.name} plan.
        </Banner>
      )}
      {checkoutResult === "pending" && (
        <Banner tone="orange" icon={Info} title="Waiting for Stripe to confirm your payment">
          Your plan will update as soon as Stripe confirms the payment. Refresh this page in a moment.
        </Banner>
      )}
      {checkoutResult === "invalid" && (
        <Banner tone="red" icon={AlertTriangle} title="We couldn't verify that checkout">
          No changes were made. If you were charged, contact support with your Stripe receipt.
        </Banner>
      )}
      {sp.canceled && <Banner tone="neutral" icon={Info} title="Checkout canceled">You weren&apos;t charged and your plan hasn&apos;t changed.</Banner>}

      {ctx.company.is_demo && (
        <Banner tone="violet" icon={Info} title="This is a demo workspace">
          Demo workspaces include Growth features for exploring and can&apos;t be billed. Create your real workspace from the workspace menu to subscribe.
        </Banner>
      )}

      {onPromo && sub.current_period_end && (
        <Banner tone="green" icon={Gift} title={`Free ${current.name} plan until ${fmt(sub.current_period_end)}`}>
          Your promo code gives you the {current.name} plan at no charge. No card is needed and nothing will be billed. When it ends, the workspace moves to the Free plan automatically unless you choose a paid plan. Nothing is deleted. Choosing a paid plan before then starts billing straight away and ends the free period.
        </Banner>
      )}

      {!configured && !ctx.company.is_demo && (
        <Card>
          <CardHeader
            title="Paid plans aren't open yet"
            description="You can use WorkloadIQ on the Free plan, or enter a promo code to use a paid plan for free. Nothing can be charged until paid plans open."
          />
          <CardBody className="pt-0">
            <details className="group rounded-xl border border-border bg-surface-2 p-4 text-sm">
              <summary className="flex cursor-pointer list-none items-center gap-2 font-medium text-muted hover:text-fg">
                <Settings2 className="h-4 w-4 shrink-0" /> Setup details for the site administrator
              </summary>
              <ul className="mt-2 list-disc space-y-1 pl-10 text-muted">
                {issues.map((i) => <li key={i}>{i}</li>)}
              </ul>
              <p className="mt-2 pl-6 text-xs text-subtle">See &ldquo;Stripe billing&rdquo; in the README for step-by-step setup.</p>
            </details>
          </CardBody>
        </Card>
      )}

      <Card>
        <CardBody className="grid gap-6 md:grid-cols-[1.2fr_1fr_1fr]">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-subtle">Current plan</p>
            <div className="mt-1 flex items-center gap-2">
              <p className="text-2xl font-semibold tracking-tight text-fg">{current.name}</p>
              <Badge tone={status.tone} dot>{status.label}</Badge>
            </div>
            <p className="mt-1 text-sm text-muted">
              {ctx.company.is_demo ? `Demo access to ${current.name} features · no charge` : onPromo && sub.current_period_end ? `Free with promo code · until ${fmt(sub.current_period_end)}` : current.priceMonthly ? `$${current.priceMonthly} / month` : "No charge"}
              {sub.current_period_end && paidActive && (sub.cancel_at_period_end ? ` · ends ${fmt(sub.current_period_end)}` : ` · renews ${fmt(sub.current_period_end)}`)}
            </p>
            {sub.cancel_at_period_end && paidActive && (
              <p className="mt-2 text-sm text-st-high-ink">Your subscription is set to end. After that, the workspace moves to the Free plan.</p>
            )}
            {sub.status === "past_due" && (
              <p className="mt-2 text-sm text-st-high-ink">Stripe couldn&apos;t collect your last payment. Update your payment method to keep paid features.</p>
            )}
            {!ctx.company.is_demo && configured && (
              <div className="mt-4">
                <SubscriptionActions hasCustomer={Boolean(sub.stripe_customer_id)} paidActive={paidActive} cancelAtPeriodEnd={sub.cancel_at_period_end} />
              </div>
            )}
          </div>
          <Usage label="Active employees" used={employees ?? 0} limit={sub.seat_limit} />
          <Usage label="Active projects" used={projects ?? 0} limit={sub.project_limit} />
        </CardBody>
      </Card>

      {canRedeem && (
        <Card>
          <CardHeader title="Have a promo code?" description="Enter it here to use a paid plan for free. No card needed." />
          <CardBody className="pt-0">
            <PromoForm initialCode={promoPrefill} />
          </CardBody>
        </Card>
      )}

      <section>
        <h2 className="mb-3 text-base font-semibold text-fg">Plans</h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {PLAN_ORDER.map((id) => {
            const plan = PLANS[id];
            const isCurrent = plan.id === current.id;
            return (
              <PlanCard
                key={id}
                plan={plan}
                highlight={isCurrent}
                badge={isCurrent ? <Badge tone="primary">Current</Badge> : id === "growth" ? <Badge tone="violet">Most popular</Badge> : undefined}
                action={
                  <PlanAction
                    planId={id}
                    planName={plan.name}
                    isCurrent={isCurrent}
                    direction={PLAN_ORDER.indexOf(id) > PLAN_ORDER.indexOf(current.id) ? "up" : "down"}
                    paidActive={paidActive}
                    cancelAtPeriodEnd={sub.cancel_at_period_end}
                    disabledReason={disabledReason}
                    overSeats={(employees ?? 0) > plan.seatLimit}
                  />
                }
              />
            );
          })}
        </div>
        <p className="mt-3 text-xs text-subtle">Prices in USD, billed monthly. Upgrades are prorated immediately; moving to Free takes effect at the end of the billing period.</p>
      </section>

      <Card className="overflow-hidden">
        <CardHeader title="Compare features" />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-y border-border bg-surface-2 text-left text-xs text-muted">
                <th className="px-5 py-2.5 font-medium">Feature</th>
                {PLAN_ORDER.map((id) => <th key={id} className="px-3 py-2.5 text-center font-medium">{PLANS[id].name}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              <tr>
                <td className="px-5 py-2.5 text-fg">Employees</td>
                {PLAN_ORDER.map((id) => <td key={id} className="px-3 py-2.5 text-center tabular-nums">{PLANS[id].seatLimit}</td>)}
              </tr>
              <tr>
                <td className="px-5 py-2.5 text-fg">Active projects</td>
                {PLAN_ORDER.map((id) => <td key={id} className="px-3 py-2.5 text-center tabular-nums">{PLANS[id].projectLimit ?? "Unlimited"}</td>)}
              </tr>
              {(Object.keys(FEATURE_LABELS) as Feature[]).filter((f) => f !== "projects" && !isFreeBetaFeature(f)).map((f) => (
                <tr key={f}>
                  <td className="px-5 py-2.5 text-fg">{FEATURE_LABELS[f]}</td>
                  {PLAN_ORDER.map((id) => (
                    <td key={id} className="px-3 py-2.5 text-center">
                      {PLANS[id].features.includes(f) ? <CheckCircle2 className="mx-auto h-4 w-4 text-primary" aria-label="Included" /> : <span className="text-subtle" aria-label="Not included">—</span>}
                    </td>
                  ))}
                </tr>
              ))}
              {FREE_BETA_FEATURES.map((f) => (
                <tr key={f}>
                  <td className="px-5 py-2.5 text-fg">
                    {FEATURE_LABELS[f]} <span className="ml-1 rounded-full bg-primary-soft px-1.5 py-px text-[11px] font-medium text-primary">Beta</span>
                  </td>
                  {PLAN_ORDER.map((id) => (
                    <td key={id} className="px-3 py-2.5 text-center text-xs font-medium text-primary">Free</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="text-xs text-subtle">WorkloadIQ Intelligence is under development and free on every plan. It isn&apos;t included in any paid plan&apos;s price, so upgrading never charges you for it.</p>
      <p className="flex items-center gap-2 text-xs text-subtle"><CreditCard className="h-3.5 w-3.5" /> WorkloadIQ never sees or stores your card details.</p>
    </div>
  );
}

function Usage({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const over = limit !== null && used > limit;
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-subtle">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-fg">
        {used}
        <span className="text-base font-normal text-muted"> / {limit ?? "∞"}</span>
      </p>
      {limit !== null && (
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${label} used`}>
          <div className={over || pct >= 100 ? "h-full rounded-full bg-st-over" : pct >= 80 ? "h-full rounded-full bg-st-high" : "h-full rounded-full bg-primary"} style={{ width: `${pct}%` }} />
        </div>
      )}
      {over && <p className="mt-1.5 text-xs text-st-over-ink">Above your plan&apos;s limit. You can&apos;t add more until you upgrade or deactivate some.</p>}
    </div>
  );
}

function Banner({ tone, icon: Icon, title, children }: { tone: "green" | "orange" | "red" | "neutral" | "violet"; icon: typeof Info; title: string; children: React.ReactNode }) {
  const cls = {
    green: "border-st-low/30 bg-st-low-soft text-st-low-ink",
    orange: "border-st-high/30 bg-st-high-soft text-st-high-ink",
    red: "border-st-over/30 bg-st-over-soft text-st-over-ink",
    neutral: "border-border bg-surface-2 text-fg",
    violet: "border-accent/30 bg-[color-mix(in_oklab,var(--accent)_10%,transparent)] text-fg",
  }[tone];
  return (
    <div className={`flex gap-3 rounded-xl border p-4 text-sm ${cls}`} role="status">
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div>
        <p className="font-medium">{title}</p>
        <p className="mt-0.5 opacity-90">{children}</p>
      </div>
    </div>
  );
}
