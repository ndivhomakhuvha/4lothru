export type PlanId = "free" | "team" | "enterprise";
export type SubscriptionStatus = "inactive" | "trialing" | "active" | "past_due" | "canceled";

export interface Plan {
  id: PlanId;
  name: string;
  description: string;
  /** Null means unlimited. */
  maxMembers: number | null;
  /** Null means unlimited. */
  maxGuides: number | null;
  retentionDays: number;
  scheduledChecks: boolean;
  priceLabel: string;
}

export const PLANS: Record<PlanId, Plan> = {
  free: {
    id: "free",
    name: "Free",
    description: "Self-hosted runs for one team.",
    maxMembers: 1,
    maxGuides: 3,
    retentionDays: 7,
    scheduledChecks: false,
    priceLabel: "$0",
  },
  team: {
    id: "team",
    name: "Team",
    description: "Hosted history, scheduled checks, and integrations.",
    maxMembers: 25,
    maxGuides: 100,
    retentionDays: 90,
    scheduledChecks: true,
    priceLabel: "$29 / month",
  },
  enterprise: {
    id: "enterprise",
    name: "Enterprise",
    description: "SSO, audit controls, long retention, and self-hosting.",
    maxMembers: null,
    maxGuides: null,
    retentionDays: 365,
    scheduledChecks: true,
    priceLabel: "Contact us",
  },
};

export interface WorkspaceEntitlementInput {
  plan: string;
  subscriptionStatus: string;
}

export function hasActiveSubscription(status: string): boolean {
  return status === "active" || status === "trialing";
}

/**
 * Paid plan features only apply while the subscription is active. Expired or
 * failed subscriptions fall back to free limits without losing stored data.
 */
export function resolvePlan(workspace: WorkspaceEntitlementInput): Plan {
  const requested = PLANS[workspace.plan as PlanId];
  if (!requested || requested.id === "free") return PLANS.free;
  return hasActiveSubscription(workspace.subscriptionStatus) ? requested : PLANS.free;
}

export function retentionCutoff(plan: Plan, now = new Date()): string {
  return new Date(now.getTime() - plan.retentionDays * 24 * 60 * 60 * 1000).toISOString();
}
