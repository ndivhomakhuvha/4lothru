import type { Database } from "./db.js";
import { generateApiKey, newId } from "./auth.js";

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  plan: string;
  subscriptionStatus: string;
  currentPeriodEnd: string | null;
  role: string;
  createdAt: string;
}

export interface WorkspaceContext extends WorkspaceSummary {
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
}

function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "workspace";
}

export async function listWorkspaces(db: Database, userId: string): Promise<WorkspaceSummary[]> {
  return db.query<WorkspaceSummary>(
    `SELECT w.id, w.name, w.slug, w.plan, w.subscription_status AS "subscriptionStatus",
            w.current_period_end AS "currentPeriodEnd", m.role, w.created_at AS "createdAt"
     FROM workspaces w
     JOIN memberships m ON m.workspace_id = w.id
     WHERE m.user_id = $1
     ORDER BY w.created_at ASC`,
    [userId],
  );
}

export async function resolveWorkspace(
  db: Database,
  userId: string,
  requestedId?: string,
): Promise<WorkspaceContext | null> {
  const params: unknown[] = [userId];
  const scope = requestedId ? "AND w.id = $2" : "";
  if (requestedId) params.push(requestedId);

  const rows = await db.query<WorkspaceContext>(
    `SELECT w.id, w.name, w.slug, w.plan, w.subscription_status AS "subscriptionStatus",
            w.stripe_customer_id AS "stripeCustomerId",
            w.stripe_subscription_id AS "stripeSubscriptionId",
            w.current_period_end AS "currentPeriodEnd", m.role, w.created_at AS "createdAt"
     FROM workspaces w
     JOIN memberships m ON m.workspace_id = w.id
     WHERE m.user_id = $1 ${scope}
     ORDER BY w.created_at ASC
     LIMIT 1`,
    params,
  );
  return rows[0] ?? null;
}

export async function createWorkspace(
  db: Database,
  userId: string,
  name: string,
): Promise<{ workspace: WorkspaceSummary; apiKey: string }> {
  return db.transaction(async (tx) => {
    const baseSlug = slugify(name);
    let slug = baseSlug;
    for (let attempt = 0; attempt < 20; attempt++) {
      const [existing] = await tx.query<{ id: string }>("SELECT id FROM workspaces WHERE slug = $1 LIMIT 1", [slug]);
      if (!existing) break;
      slug = `${baseSlug}-${Math.random().toString(36).slice(2, 6)}`;
    }

    const workspaceId = newId();
    const apiKey = generateApiKey();
    await tx.query("INSERT INTO workspaces (id, name, slug, plan) VALUES ($1, $2, $3, 'free')", [
      workspaceId,
      name,
      slug,
    ]);
    await tx.query("INSERT INTO memberships (user_id, workspace_id, role) VALUES ($1, $2, 'owner')", [
      userId,
      workspaceId,
    ]);
    await tx.query("INSERT INTO api_keys (id, workspace_id, key, name) VALUES ($1, $2, $3, 'default')", [
      newId(),
      workspaceId,
      apiKey,
    ]);

    const [workspace] = await tx.query<WorkspaceSummary>(
      `SELECT w.id, w.name, w.slug, w.plan, w.subscription_status AS "subscriptionStatus",
              w.current_period_end AS "currentPeriodEnd", m.role, w.created_at AS "createdAt"
       FROM workspaces w JOIN memberships m ON m.workspace_id = w.id
       WHERE w.id = $1 AND m.user_id = $2`,
      [workspaceId, userId],
    );

    return { workspace: workspace!, apiKey };
  });
}

export async function getWorkspaceApiKey(db: Database, workspaceId: string): Promise<string | null> {
  const rows = await db.query<{ key: string }>(
    "SELECT key FROM api_keys WHERE workspace_id = $1 ORDER BY created_at ASC LIMIT 1",
    [workspaceId],
  );
  return rows[0]?.key ?? null;
}

export async function findWorkspaceByApiKey(db: Database, key: string): Promise<WorkspaceContext | null> {
  const rows = await db.query<WorkspaceContext>(
    `SELECT w.id, w.name, w.slug, w.plan, w.subscription_status AS "subscriptionStatus",
            w.stripe_customer_id AS "stripeCustomerId",
            w.stripe_subscription_id AS "stripeSubscriptionId",
            w.current_period_end AS "currentPeriodEnd", 'api' AS role, w.created_at AS "createdAt"
     FROM api_keys k JOIN workspaces w ON w.id = k.workspace_id
     WHERE k.key = $1
     LIMIT 1`,
    [key],
  );
  return rows[0] ?? null;
}

export async function countMembers(db: Database, workspaceId: string): Promise<number> {
  const [row] = await db.query<{ count: string }>("SELECT COUNT(*)::text AS count FROM memberships WHERE workspace_id = $1", [
    workspaceId,
  ]);
  return Number(row?.count ?? 0);
}
