import "server-only";
import Stripe from "stripe";
import { env, features } from "@/lib/env";
import { PLANS, promoEnded, type PlanId } from "@/lib/plans";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Stripe integration. Every subscription change written to the database comes
 * from an object fetched from (or signed by) Stripe — never from the browser.
 * Subscriptions are only writable with the service-role key (RLS blocks clients).
 */

let stripe: Stripe | null = null;
export function getStripe(): Stripe | null {
  if (!features.stripe()) return null;
  stripe ??= new Stripe(env.stripeSecretKey, { appInfo: { name: "WorkloadIQ" } });
  return stripe;
}

export type PaidPlanId = Exclude<PlanId, "free">;
export const PAID_PLANS: PaidPlanId[] = ["starter", "growth", "business"];

export function priceIdFor(plan: PaidPlanId): string {
  return env.stripePrices[plan];
}

export function planForPrice(priceId: string | null | undefined): PaidPlanId | null {
  if (!priceId) return null;
  return PAID_PLANS.find((p) => env.stripePrices[p] === priceId) ?? null;
}

/** What is missing before billing can work (shown to owners, never secret values). */
export function billingSetupIssues(): string[] {
  const issues: string[] = [];
  if (!env.stripeSecretKey) issues.push("STRIPE_SECRET_KEY is not set.");
  for (const p of PAID_PLANS) if (!env.stripePrices[p]) issues.push(`STRIPE_PRICE_${p.toUpperCase()} is not set.`);
  if (!env.stripeWebhookSecret) issues.push("STRIPE_WEBHOOK_SECRET is not set, so Stripe can't confirm payments and changes to WorkloadIQ.");
  if (!env.supabaseServiceKey) issues.push("SUPABASE_SERVICE_ROLE_KEY is not set, so verified Stripe updates can't be saved.");
  return issues;
}

export const billingReady = () => billingSetupIssues().length === 0;

const PAID_STATUSES = new Set(["active", "trialing", "past_due"]);

/**
 * Write a Stripe subscription to the company's subscription row.
 * `companyId` must come from trusted metadata we set when creating the checkout.
 */
export async function syncSubscription(companyId: string, sub: Stripe.Subscription): Promise<void> {
  const admin = createAdminClient();
  if (!admin) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required to save subscription changes.");
  const item = sub.items.data[0];
  const priceId = item?.price?.id ?? null;
  const plan = planForPrice(priceId);
  const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;

  // Ignore events for an older subscription once the company has moved to a newer one.
  const { data: current } = await admin.from("subscriptions").select("stripe_subscription_id, status, current_period_end").eq("company_id", companyId).maybeSingle();
  if (current?.status === "demo") return;
  // Don't let an unfinished checkout end a promo that is still running.
  if (current?.status === "promo" && !promoEnded(current.status, current.current_period_end) && !(plan !== null && PAID_STATUSES.has(sub.status))) return;
  if (current?.stripe_subscription_id && current.stripe_subscription_id !== sub.id && !PAID_STATUSES.has(sub.status)) return;

  const paid = plan !== null && PAID_STATUSES.has(sub.status);
  const effective = paid ? PLANS[plan] : PLANS.free;
  const ended = sub.status === "canceled" || sub.status === "incomplete_expired";

  const { error } = await admin.from("subscriptions").upsert({
    company_id: companyId,
    plan: effective.id,
    // Keep Stripe's status while it's meaningful; a lapsed subscription reverts to the Free plan.
    status: paid ? sub.status : ended ? "active" : sub.status,
    seat_limit: effective.seatLimit,
    project_limit: effective.projectLimit,
    stripe_customer_id: customerId,
    stripe_subscription_id: ended ? null : sub.id,
    stripe_price_id: ended ? null : priceId,
    current_period_end: item?.current_period_end ? new Date(item.current_period_end * 1000).toISOString() : null,
    cancel_at_period_end: Boolean(sub.cancel_at_period_end || sub.cancel_at),
  });
  if (error) throw new Error(`Failed to save subscription: ${error.message}`);
}

/** Find (or create) the Stripe customer for a company. */
export async function ensureCustomer(s: Stripe, company: { id: string; name: string }, existing: string | null, email: string): Promise<string> {
  if (existing) return existing;
  const customer = await s.customers.create(
    { name: company.name, email, metadata: { company_id: company.id } },
    { idempotencyKey: `customer-${company.id}` },
  );
  const admin = createAdminClient();
  if (admin) await admin.from("subscriptions").update({ stripe_customer_id: customer.id }).eq("company_id", company.id);
  return customer.id;
}

/**
 * Called when the owner returns from Checkout. Re-fetches the session from Stripe
 * and only syncs it if it belongs to this company and is complete — so a crafted
 * URL can't grant a plan. (The webhook does the same thing independently.)
 */
export async function confirmCheckoutSession(sessionId: string, companyId: string): Promise<"synced" | "pending" | "invalid"> {
  const s = getStripe();
  if (!s || !/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return "invalid";
  try {
    const session = await s.checkout.sessions.retrieve(sessionId, { expand: ["subscription"] });
    if (session.metadata?.company_id !== companyId || session.client_reference_id !== companyId) return "invalid";
    if (session.status !== "complete" || !session.subscription || typeof session.subscription === "string") return "pending";
    await syncSubscription(companyId, session.subscription);
    return "synced";
  } catch (e) {
    // Unknown session IDs are rejected by Stripe: treat as invalid, not "pending".
    if ((e as { type?: string })?.type === "StripeInvalidRequestError") return "invalid";
    console.error("[billing] confirm checkout", e);
    return "pending";
  }
}
