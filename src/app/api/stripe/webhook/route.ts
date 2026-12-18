import { NextResponse, type NextRequest } from "next/server";
import type Stripe from "stripe";
import { env } from "@/lib/env";
import { getStripe, syncSubscription } from "@/lib/billing";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Stripe webhook. The payload is trusted only after its signature has been
 * verified with STRIPE_WEBHOOK_SECRET; subscription state is then re-fetched
 * from Stripe so events arriving out of order can't roll a plan back.
 */
export async function POST(req: NextRequest) {
  const stripe = getStripe();
  if (!stripe || !env.stripeWebhookSecret) {
    return NextResponse.json({ error: "Stripe webhooks are not configured." }, { status: 503 });
  }
  const signature = req.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "Missing signature." }, { status: 400 });

  let event: Stripe.Event;
  try {
    const body = await req.text();
    event = stripe.webhooks.constructEvent(body, signature, env.stripeWebhookSecret);
  } catch {
    return NextResponse.json({ error: "Invalid signature." }, { status: 400 });
  }

  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object;
        const companyId = session.metadata?.company_id;
        if (session.mode === "subscription" && companyId && session.subscription) {
          const subId = typeof session.subscription === "string" ? session.subscription : session.subscription.id;
          await syncSubscription(companyId, await stripe.subscriptions.retrieve(subId));
        }
        break;
      }
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
      case "customer.subscription.paused":
      case "customer.subscription.resumed": {
        const obj = event.data.object;
        const companyId = await companyFor(obj);
        if (!companyId) break;
        // Deleted subscriptions can still be retrieved; use the latest state either way.
        const latest = await stripe.subscriptions.retrieve(obj.id).catch(() => obj);
        await syncSubscription(companyId, latest);
        break;
      }
      default:
        break;
    }
  } catch (e) {
    console.error("[stripe webhook]", event.type, e);
    // 500 makes Stripe retry later.
    return NextResponse.json({ error: "Webhook handler failed." }, { status: 500 });
  }
  return NextResponse.json({ received: true });
}

async function companyFor(sub: Stripe.Subscription): Promise<string | null> {
  if (sub.metadata?.company_id) return sub.metadata.company_id;
  const admin = createAdminClient();
  if (!admin) return null;
  const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const { data } = await admin.from("subscriptions").select("company_id").eq("stripe_customer_id", customerId).maybeSingle();
  return data?.company_id ?? null;
}
