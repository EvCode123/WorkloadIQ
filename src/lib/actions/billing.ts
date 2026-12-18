"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type Stripe from "stripe";
import { getAppContext, type AppContext, PREVIEW_READ_ONLY } from "@/lib/data/context";
import { createClient } from "@/lib/supabase/server";
import { env } from "@/lib/env";
import { PLANS } from "@/lib/plans";
import { billingSetupIssues, ensureCustomer, getStripe, PAID_PLANS, priceIdFor, syncSubscription, type PaidPlanId } from "@/lib/billing";

export type BillingResult = { ok: true; message?: string } | { ok: false; error: string };

const planSchema = z.enum(PAID_PLANS as [PaidPlanId, ...PaidPlanId[]]);

/** Owner + configured + not a demo workspace. */
async function guard(): Promise<{ ctx: AppContext; stripe: Stripe } | { error: string }> {
  const ctx = await getAppContext();
  if (!ctx) return { error: "Your session has expired. Please sign in again." };
  if (ctx.preview) return { error: PREVIEW_READ_ONLY };
  if (ctx.role !== "owner") return { error: "Only the workspace owner can manage billing." };
  if (ctx.company.is_demo) return { error: "Demo workspaces can't be billed. Create your real workspace to subscribe." };
  const issues = billingSetupIssues();
  const stripe = getStripe();
  if (!stripe || issues.length) return { error: "Billing isn't configured on this server yet." };
  return { ctx, stripe };
}

async function activeEmployees(companyId: string) {
  const supabase = await createClient();
  const { count } = await supabase.from("employees").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("status", "active");
  return count ?? 0;
}

function stripeMessage(e: unknown): string {
  console.error("[billing]", e);
  const err = e as { type?: string; message?: string };
  if (err?.type === "StripeCardError" || err?.type === "StripeInvalidRequestError") return err.message ?? "Stripe rejected the request.";
  return "We couldn't reach Stripe. Please try again in a moment.";
}

/** Start a Stripe Checkout session for a company without an active paid subscription. */
export async function startCheckout(plan: string): Promise<BillingResult> {
  const g = await guard();
  if ("error" in g) return { ok: false, error: g.error };
  const parsed = planSchema.safeParse(plan);
  if (!parsed.success) return { ok: false, error: "Unknown plan." };
  const { ctx, stripe } = g;
  const target = PLANS[parsed.data];

  if (ctx.subscription.stripe_subscription_id && ["active", "trialing", "past_due"].includes(ctx.subscription.status)) {
    return changePlan(parsed.data);
  }
  const employees = await activeEmployees(ctx.company.id);
  if (employees > target.seatLimit) {
    return { ok: false, error: `${target.name} allows ${target.seatLimit} active employees and you have ${employees}. Deactivate some employees or pick a larger plan.` };
  }

  let url: string | null = null;
  try {
    const customer = await ensureCustomer(stripe, ctx.company, ctx.subscription.stripe_customer_id, ctx.user.email);
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer,
      line_items: [{ price: priceIdFor(parsed.data), quantity: 1 }],
      client_reference_id: ctx.company.id,
      metadata: { company_id: ctx.company.id, plan: parsed.data },
      subscription_data: { metadata: { company_id: ctx.company.id } },
      allow_promotion_codes: true,
      success_url: `${env.appUrl}${ctx.base}/billing?checkout={CHECKOUT_SESSION_ID}`,
      cancel_url: `${env.appUrl}${ctx.base}/billing?canceled=1`,
    });
    url = session.url;
  } catch (e) {
    return { ok: false, error: stripeMessage(e) };
  }
  if (!url) return { ok: false, error: "Stripe didn't return a checkout page." };
  redirect(url);
}

/** Switch an existing paid subscription to another paid plan (prorated). */
export async function changePlan(plan: string): Promise<BillingResult> {
  const g = await guard();
  if ("error" in g) return { ok: false, error: g.error };
  const parsed = planSchema.safeParse(plan);
  if (!parsed.success) return { ok: false, error: "Unknown plan." };
  const { ctx, stripe } = g;
  const subId = ctx.subscription.stripe_subscription_id;
  if (!subId) return startCheckout(parsed.data);
  const target = PLANS[parsed.data];
  const employees = await activeEmployees(ctx.company.id);
  if (employees > target.seatLimit) {
    return { ok: false, error: `${target.name} allows ${target.seatLimit} active employees and you have ${employees}. Deactivate some employees first.` };
  }
  try {
    let sub = await stripe.subscriptions.retrieve(subId);
    const item = sub.items.data[0];
    if (!item) return { ok: false, error: "This subscription has no plan item. Use Manage billing to fix it." };
    if (item.price.id === priceIdFor(parsed.data)) return { ok: true, message: `You're already on ${target.name}.` };
    if (sub.cancel_at_period_end) sub = await stripe.subscriptions.update(subId, { cancel_at_period_end: false });
    // pending_if_incomplete: the change only applies once Stripe has collected any amount due.
    sub = await stripe.subscriptions.update(subId, {
      items: [{ id: item.id, price: priceIdFor(parsed.data) }],
      proration_behavior: "always_invoice",
      payment_behavior: "pending_if_incomplete",
    });
    await syncSubscription(ctx.company.id, sub);
    revalidatePath("/", "layout");
    if (sub.pending_update) {
      return { ok: true, message: "Stripe couldn't collect the prorated payment yet, so your plan hasn't changed. Update your payment method in Manage billing." };
    }
    return { ok: true, message: `Your plan is now ${target.name}.` };
  } catch (e) {
    return { ok: false, error: stripeMessage(e) };
  }
}

/** Cancel at the end of the current billing period (downgrade to Free). */
export async function cancelSubscription(): Promise<BillingResult> {
  return setCancelAtPeriodEnd(true);
}

export async function resumeSubscription(): Promise<BillingResult> {
  return setCancelAtPeriodEnd(false);
}

async function setCancelAtPeriodEnd(cancel: boolean): Promise<BillingResult> {
  const g = await guard();
  if ("error" in g) return { ok: false, error: g.error };
  const { ctx, stripe } = g;
  const subId = ctx.subscription.stripe_subscription_id;
  if (!subId) return { ok: false, error: "There's no paid subscription to change." };
  try {
    const sub = await stripe.subscriptions.update(subId, { cancel_at_period_end: cancel });
    await syncSubscription(ctx.company.id, sub);
    revalidatePath("/", "layout");
    return {
      ok: true,
      message: cancel ? "Your subscription will end at the close of this billing period. You keep paid features until then." : "Your subscription will continue.",
    };
  } catch (e) {
    return { ok: false, error: stripeMessage(e) };
  }
}

/** Open the Stripe customer portal (payment methods, invoices). */
export async function openBillingPortal(): Promise<BillingResult> {
  const g = await guard();
  if ("error" in g) return { ok: false, error: g.error };
  const { ctx, stripe } = g;
  if (!ctx.subscription.stripe_customer_id) return { ok: false, error: "You don't have billing details yet. Choose a plan first." };
  if (ctx.preview) return { ok: false, error: PREVIEW_READ_ONLY };
  let url: string;
  try {
    const session = await stripe.billingPortal.sessions.create({ customer: ctx.subscription.stripe_customer_id, return_url: `${env.appUrl}${ctx.base}/billing` });
    url = session.url;
  } catch (e) {
    return { ok: false, error: stripeMessage(e) };
  }
  redirect(url);
}

// ---------- Promo codes --------------------------------------------------------

const promoSchema = z
  .string()
  .trim()
  .min(3, "Enter a promo code.")
  .max(40, "That promo code isn't valid.")
  .regex(/^[A-Za-z0-9_-]+$/, "That promo code isn't valid.");

/** In-memory throttle per user (per server instance) against guessing codes. */
const promoAttempts = new Map<string, number[]>();
function promoThrottled(userId: string, max = 10, windowMs = 60 * 60 * 1000): boolean {
  const now = Date.now();
  const recent = (promoAttempts.get(userId) ?? []).filter((t) => now - t < windowMs);
  recent.push(now);
  promoAttempts.set(userId, recent);
  return recent.length > max;
}

const PROMO_ERRORS: Record<string, string> = {
  PROMO_FORBIDDEN: "Only the workspace owner can redeem a promo code.",
  PROMO_DEMO: "Promo codes can't be used in a demo workspace. Create your real workspace first.",
  PROMO_INVALID: "That promo code isn't valid.",
  PROMO_USED: "This workspace has already used that promo code.",
  PROMO_PAID: "This workspace already has a paid subscription, so a promo code can't be added.",
};

/**
 * Redeem a promo code. Everything is checked in the database by
 * redeem_promo_code(): who you are, the code, and the workspace. No payment is
 * involved, so nothing here touches Stripe.
 */
export async function redeemPromoCode(code: string): Promise<BillingResult> {
  const ctx = await getAppContext();
  if (!ctx) return { ok: false, error: "Your session has expired. Please sign in again." };
  if (ctx.preview) return { ok: false, error: PREVIEW_READ_ONLY };
  if (ctx.role !== "owner") return { ok: false, error: PROMO_ERRORS.PROMO_FORBIDDEN };
  if (ctx.company.is_demo) return { ok: false, error: PROMO_ERRORS.PROMO_DEMO };
  const parsed = promoSchema.safeParse(code);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? PROMO_ERRORS.PROMO_INVALID };
  if (promoThrottled(ctx.user.id)) return { ok: false, error: "Too many attempts. Please try again in an hour." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("redeem_promo_code", { p_company: ctx.company.id, p_code: parsed.data });
  if (error) {
    const key = /^(PROMO_[A-Z]+)/.exec(error.message)?.[1];
    if (key === "PROMO_ACTIVE") return { ok: false, error: error.message.replace(/^PROMO_ACTIVE:\s*/, "") };
    if (key && PROMO_ERRORS[key]) return { ok: false, error: PROMO_ERRORS[key] };
    console.error("[billing] redeem promo", error.message);
    return { ok: false, error: "We couldn't apply that code. Please try again." };
  }
  const row = data?.[0];
  const plan = row ? PLANS[row.plan as PaidPlanId] : null;
  revalidatePath("/", "layout");
  return {
    ok: true,
    message: plan && row
      ? `Promo applied: ${plan.name} plan free until ${new Date(row.ends_at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}.`
      : "Promo applied.",
  };
}
