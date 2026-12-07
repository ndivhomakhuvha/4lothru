import type Stripe from "stripe";
import type { Database } from "./db.js";
import { countMembers, type WorkspaceContext } from "./workspaces.js";
import { countRuns } from "./runs.js";
import { countHostedGuides } from "./guides.js";
import { PLANS, resolvePlan, retentionCutoff, type Plan, type PlanId } from "./plans.js";

export interface BillingEnv {
  viewerOrigin: string;
  stripeSecretKey?: string;
  stripeWebhookSecret?: string;
  stripePriceTeam?: string;
  stripePriceEnterprise?: string;
}

export interface BillingStatus {
  plan: Plan;
  subscriptionStatus: string;
  currentPeriodEnd: string | null;
  configured: boolean;
  usage: {
    members: number;
    guides: number;
    runs: number;
  };
}

let stripeClient: Stripe | null = null;

async function getStripe(secret: string): Promise<Stripe> {
  if (!stripeClient) {
    const { default: StripeConstructor } = await import("stripe");
    stripeClient = new StripeConstructor(secret);
  }
  return stripeClient;
}

function priceFor(plan: PlanId, env: BillingEnv): string | undefined {
  if (plan === "team") return env.stripePriceTeam;
  if (plan === "enterprise") return env.stripePriceEnterprise;
  return undefined;
}

export function billingConfigured(env: BillingEnv): boolean {
  return Boolean(env.stripeSecretKey && env.stripePriceTeam);
}

export async function getBillingStatus(
  controlDb: Database,
  dataDb: Database | null,
  workspace: WorkspaceContext,
  env: BillingEnv,
): Promise<BillingStatus> {
  const plan = resolvePlan({ plan: workspace.plan, subscriptionStatus: workspace.subscriptionStatus });
  const cutoff = retentionCutoff(plan);
  return {
    plan,
    subscriptionStatus: workspace.subscriptionStatus,
    currentPeriodEnd: workspace.currentPeriodEnd,
    configured: billingConfigured(env),
    usage: {
      members: await countMembers(controlDb, workspace.id),
      guides: dataDb ? await countHostedGuides(dataDb, workspace.id) : 0,
      runs: dataDb ? await countRuns(dataDb, workspace.id, cutoff) : 0,
    },
  };
}

export async function createCheckoutUrl(
  db: Database,
  workspace: WorkspaceContext,
  userEmail: string,
  planId: PlanId,
  env: BillingEnv,
): Promise<string> {
  if (!env.stripeSecretKey) throw new Error("Stripe is not configured.");
  const price = priceFor(planId, env);
  if (!price) throw new Error(`No Stripe price configured for the ${planId} plan.`);

  const stripe = await getStripe(env.stripeSecretKey);
  let customerId = workspace.stripeCustomerId;
  if (!customerId) {
    const customer = await stripe.customers.create({
      email: userEmail,
      name: workspace.name,
      metadata: { workspaceId: workspace.id },
    });
    customerId = customer.id;
    await db.query("UPDATE workspaces SET stripe_customer_id = $1 WHERE id = $2", [customerId, workspace.id]);
  }

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    line_items: [{ price, quantity: 1 }],
    allow_promotion_codes: true,
    success_url: `${env.viewerOrigin.replace(/\/$/, "")}/billing?checkout=success`,
    cancel_url: `${env.viewerOrigin.replace(/\/$/, "")}/billing?checkout=cancel`,
    client_reference_id: workspace.id,
    metadata: { workspaceId: workspace.id, plan: planId },
  });

  if (!session.url) throw new Error("Stripe did not return a checkout URL.");
  return session.url;
}

export async function createPortalUrl(workspace: WorkspaceContext, env: BillingEnv): Promise<string> {
  if (!env.stripeSecretKey) throw new Error("Stripe is not configured.");
  if (!workspace.stripeCustomerId) throw new Error("This workspace has no Stripe customer yet.");

  const stripe = await getStripe(env.stripeSecretKey);
  const session = await stripe.billingPortal.sessions.create({
    customer: workspace.stripeCustomerId,
    return_url: `${env.viewerOrigin.replace(/\/$/, "")}/billing`,
  });
  return session.url;
}

function subscriptionPeriodEnd(subscription: Stripe.Subscription): string | null {
  const value = (subscription as unknown as { current_period_end?: number }).current_period_end;
  return typeof value === "number" ? new Date(value * 1000).toISOString() : null;
}

function customerIdOf(value: string | Stripe.Customer | Stripe.DeletedCustomer | null): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

export async function handleStripeWebhook(
  db: Database,
  rawBody: string,
  signature: string | undefined,
  env: BillingEnv,
): Promise<number> {
  if (!env.stripeSecretKey || !env.stripeWebhookSecret) return 503;
  if (!signature) return 400;

  const stripe = await getStripe(env.stripeSecretKey);
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, env.stripeWebhookSecret);
  } catch {
    return 400;
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const workspaceId = session.metadata?.workspaceId;
    if (workspaceId) {
      await db.query(
        `UPDATE workspaces
         SET plan = COALESCE($1, plan),
             subscription_status = 'active',
             stripe_customer_id = COALESCE($2, stripe_customer_id),
             stripe_subscription_id = COALESCE($3, stripe_subscription_id)
         WHERE id = $4`,
        [
          session.metadata?.plan ?? null,
          customerIdOf(session.customer),
          typeof session.subscription === "string" ? session.subscription : session.subscription?.id ?? null,
          workspaceId,
        ],
      );
    }
  }

  if (event.type === "customer.subscription.created" || event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
    const subscription = event.data.object as Stripe.Subscription;
    const workspaceId = subscription.metadata?.workspaceId;
    const customerId = customerIdOf(subscription.customer);
    const values = [
      subscription.metadata?.plan ?? null,
      subscription.status,
      subscriptionPeriodEnd(subscription),
      subscription.id,
      customerId,
    ];

    if (workspaceId) {
      await db.query(
        `UPDATE workspaces
         SET plan = COALESCE($1, plan),
             subscription_status = $2,
             current_period_end = $3,
             stripe_subscription_id = $4,
             stripe_customer_id = COALESCE($5, stripe_customer_id)
         WHERE id = $6`,
        [...values, workspaceId],
      );
    } else if (customerId) {
      await db.query(
        `UPDATE workspaces
         SET plan = COALESCE($1, plan),
             subscription_status = $2,
             current_period_end = $3,
             stripe_subscription_id = $4
         WHERE stripe_customer_id = $5`,
        [values[0], values[1], values[2], values[3], customerId],
      );
    }
  }

  return 200;
}

export function planCatalog(): Plan[] {
  return Object.values(PLANS);
}
