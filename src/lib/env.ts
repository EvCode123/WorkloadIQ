import "server-only";

/**
 * Server-side configuration. Secret values are read only on the server and
 * never passed to client components.
 */
export const env = {
  appUrl: (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, ""),
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  supabaseServiceKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  anthropicKey: process.env.ANTHROPIC_API_KEY ?? "",
  aiModel: process.env.AI_MODEL || "claude-opus-5-5",
  stripeSecretKey: process.env.STRIPE_SECRET_KEY ?? "",
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET ?? "",
  stripePrices: {
    starter: process.env.STRIPE_PRICE_STARTER ?? "",
    growth: process.env.STRIPE_PRICE_GROWTH ?? "",
    business: process.env.STRIPE_PRICE_BUSINESS ?? "",
  },
  resendKey: process.env.RESEND_API_KEY ?? "",
  emailFrom: process.env.EMAIL_FROM || "WorkloadIQ <notifications@example.com>",
  cronSecret: process.env.CRON_SECRET ?? "",
};

export const features = {
  ai: () => Boolean(env.anthropicKey),
  stripe: () => Boolean(env.stripeSecretKey),
  stripeWebhooks: () => Boolean(env.stripeSecretKey && env.stripeWebhookSecret),
  email: () => Boolean(env.resendKey),
  serviceRole: () => Boolean(env.supabaseServiceKey),
};
