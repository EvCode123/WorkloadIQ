/**
 * Subscription plans. Edit prices, limits and features here — this file is the
 * single source of truth for the app. Stripe price IDs are mapped in
 * src/lib/billing.ts via environment variables (STRIPE_PRICE_*). When a plan's
 * seat limit changes, existing subscribers pick it up on their next Stripe sync.
 */
export type PlanId = "free" | "starter" | "growth" | "business";

export type Feature =
  | "projects"
  | "workload_history"
  | "reports_basic"
  | "reports_advanced"
  | "csv_export"
  | "notifications"
  | "ai_assistant"
  | "smart_distribution"
  | "bottlenecks"
  | "custom_thresholds"
  | "manager_scopes"
  | "audit_log";

export interface Plan {
  id: PlanId;
  name: string;
  priceMonthly: number; // USD
  seatLimit: number;
  tagline: string;
  highlights: string[];
  features: Feature[];
  /** Max active projects (null = unlimited) */
  projectLimit: number | null;
}

export const PLANS: Record<PlanId, Plan> = {
  free: {
    id: "free",
    name: "Free",
    priceMonthly: 0,
    seatLimit: 3,
    projectLimit: 2,
    tagline: "Try WorkloadIQ with a small team.",
    highlights: ["Up to 3 employees", "Basic dashboard", "Basic task management", "Limited workload reports"],
    features: ["projects", "reports_basic", "notifications"],
  },
  starter: {
    id: "starter",
    name: "Starter",
    priceMonthly: 49,
    seatLimit: 15,
    projectLimit: null,
    tagline: "Complete workload tracking for growing teams.",
    highlights: [
      "Up to 15 employees",
      "Complete workload tracking & history",
      "Task and project management",
      "Basic analytics & CSV export",
      "Notifications",
    ],
    features: ["projects", "workload_history", "reports_basic", "csv_export", "notifications"],
  },
  growth: {
    id: "growth",
    name: "Growth",
    priceMonthly: 99,
    seatLimit: 50,
    projectLimit: null,
    tagline: "Smart distribution and bottleneck detection.",
    highlights: [
      "Up to 50 employees",
      "Smart task distribution",
      "Bottleneck detection",
      "Advanced reports",
    ],
    features: [
      "projects",
      "workload_history",
      "reports_basic",
      "reports_advanced",
      "csv_export",
      "notifications",
      "smart_distribution",
      "bottlenecks",
    ],
  },
  business: {
    id: "business",
    name: "Business",
    priceMonthly: 199,
    seatLimit: 150,
    projectLimit: null,
    tagline: "Advanced analytics and control for larger organizations.",
    highlights: [
      "Up to 150 employees",
      "Everything in Growth",
      "Custom workload thresholds & working days",
      "Department-scoped managers",
      "Full activity audit log",
    ],
    features: [
      "projects",
      "workload_history",
      "reports_basic",
      "reports_advanced",
      "csv_export",
      "notifications",
      "smart_distribution",
      "bottlenecks",
      "custom_thresholds",
      "manager_scopes",
      "audit_log",
    ],
  },
};

/**
 * Features that are free for every workspace while they are under development.
 * They are deliberately NOT listed in any plan's `features` or `highlights`, so
 * no one pays for them. To make one a paid feature later, remove it from this
 * list and add it to the plans that should include it.
 */
export const FREE_BETA_FEATURES: readonly Feature[] = ["ai_assistant"];

export function isFreeBetaFeature(feature: Feature): boolean {
  return FREE_BETA_FEATURES.includes(feature);
}

export const PLAN_ORDER: PlanId[] = ["free", "starter", "growth", "business"];

export const FEATURE_LABELS: Record<Feature, string> = {
  projects: "Projects",
  workload_history: "Workload history",
  reports_basic: "Basic reports",
  reports_advanced: "Advanced reports",
  csv_export: "CSV export",
  notifications: "Notifications",
  ai_assistant: "WorkloadIQ Intelligence",
  smart_distribution: "Smart Distribution",
  bottlenecks: "Bottleneck detection",
  custom_thresholds: "Custom workload thresholds",
  manager_scopes: "Department-scoped managers",
  audit_log: "Activity audit log",
};

export function getPlan(id: string | null | undefined): Plan {
  return PLANS[(id as PlanId) in PLANS ? (id as PlanId) : "free"];
}

/** Lowest plan that includes a feature (for upgrade prompts). */
export function minimumPlanFor(feature: Feature): Plan {
  for (const id of PLAN_ORDER) {
    if (PLANS[id].features.includes(feature)) return PLANS[id];
  }
  return PLANS.business;
}

/** Subscription states in which paid features stay available. */
export const ACTIVE_STATUSES = new Set(["active", "trialing", "past_due", "demo", "promo"]);

/** How long a promo code lasts is stored in the database; this is the public offer text. */
export const PROMO_OFFER = { plan: "business" as PlanId, months: 3 };

/** A promo whose end date has passed counts as the Free plan (the daily job also rewrites the row). */
export function promoEnded(status: string, periodEnd: string | null, now = Date.now()): boolean {
  return status === "promo" && (!periodEnd || new Date(periodEnd).getTime() <= now);
}

export function planHasFeature(planId: string, status: string, feature: Feature): boolean {
  if (isFreeBetaFeature(feature)) return true;
  const plan = ACTIVE_STATUSES.has(status) ? getPlan(planId) : PLANS.free;
  return plan.features.includes(feature);
}
