import "dotenv/config";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { createDatabase, migrate, type Database } from "./db.js";
import { SCHEMA_STATEMENTS } from "./schema.js";
import {
  SESSION_COOKIE,
  clearSessionCookie,
  createSession,
  deleteSession,
  findSessionUser,
  hashPassword,
  newId,
  parseCookies,
  sessionCookie,
  verifyPassword,
  type SessionUser,
} from "./auth.js";
import {
  countMembers,
  createWorkspace,
  findWorkspaceByApiKey,
  getWorkspaceApiKey,
  listWorkspaces,
  resolveWorkspace,
  type WorkspaceContext,
} from "./workspaces.js";
import {
  createRun,
  deleteRun,
  getRun,
  ingestRunEvent,
  listGuideHealth,
  listGuideRuns,
  type IngestEvent,
} from "./runs.js";
import {
  billingConfigured,
  createCheckoutUrl,
  createPortalUrl,
  getBillingStatus,
  handleStripeWebhook,
  planCatalog,
  type BillingEnv,
} from "./billing.js";
import { PLANS, resolvePlan, retentionCutoff, type PlanId } from "./plans.js";
import {
  createGuideToken,
  deleteHostedGuide,
  getHostedGuide,
  getHostedGuideRecord,
  listHostedGuides,
  saveHostedGuide,
  verifyGuideToken,
  countHostedGuides,
  canReadGuide,
  type GuideVisibility,
} from "./guides.js";
import {
  acceptInvite,
  countOwners,
  getMemberRole,
  inviteMember,
  isAdminRole,
  listInvites,
  listMembers,
  removeMember,
  type MemberRole,
} from "./members.js";
import { listAudit, recordAudit } from "./audit.js";
import { MailService } from "./mail.js";
import { completeSso, ssoConfigFromEnv, ssoConfigured, startSso, SSO_COOKIE } from "./sso.js";
import { RateLimiter } from "./rate-limit.js";
import { startMaintenance } from "./maintenance.js";
import {
  getWorkspaceDataDatabase,
  getWorkspaceDatabaseStatus,
  provisionWorkspaceDatabase,
  testWorkspaceDatabase,
  WorkspaceDataError,
} from "./workspace-db.js";
import { GuideSchema } from "@4lothru/guide-schema";

export interface CloudEnv extends BillingEnv {
  viewerOrigin: string;
  secureCookies?: boolean;
  port?: number;
  host?: string;
  guideTokenSecret?: string;
  publicApiUrl?: string;
  workspaceDbSecret?: string;
}

export interface CloudServerOptions {
  db: Database;
  env: Partial<CloudEnv>;
}

interface MePayload {
  user: SessionUser;
  workspaces: Awaited<ReturnType<typeof listWorkspaces>>;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function envWithDefaults(env: Partial<CloudEnv>): CloudEnv {
  return {
    viewerOrigin: env.viewerOrigin ?? process.env.VIEWER_ORIGIN ?? "http://localhost:5173",
    secureCookies: env.secureCookies ?? process.env.NODE_ENV === "production",
    stripeSecretKey: env.stripeSecretKey ?? process.env.STRIPE_SECRET_KEY,
    stripeWebhookSecret: env.stripeWebhookSecret ?? process.env.STRIPE_WEBHOOK_SECRET,
    stripePriceTeam: env.stripePriceTeam ?? process.env.STRIPE_PRICE_TEAM,
    stripePriceEnterprise: env.stripePriceEnterprise ?? process.env.STRIPE_PRICE_ENTERPRISE,
    port: env.port ?? Number(process.env.CLOUD_PORT ?? 8788),
    host: env.host ?? process.env.CLOUD_HOST ?? "0.0.0.0",
    guideTokenSecret: env.guideTokenSecret ?? process.env.GUIDE_TOKEN_SECRET ?? "dev-guide-token-secret",
    publicApiUrl: env.publicApiUrl ?? process.env.PUBLIC_API_URL,
    workspaceDbSecret: env.workspaceDbSecret || process.env.WORKSPACE_DB_SECRET || undefined,
  };
}

function sendJson(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, {
    "Content-Type": "application/json",
    ...headers,
  });
  res.end(JSON.stringify(body));
}

function applyCors(req: IncomingMessage, res: ServerResponse, env: CloudEnv, allowAny: boolean): void {
  const origin = req.headers.origin;
  if (allowAny) {
    res.setHeader("Access-Control-Allow-Origin", "*");
  } else if (origin && origin === env.viewerOrigin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Workspace-Id, X-4lothru-Key");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
}

async function readRawBody(req: IncomingMessage, limit = 8 * 1024 * 1024): Promise<string> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > limit) throw new HttpError(413, "Request body too large.");
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function readJsonBody<T>(req: IncomingMessage, schema: z.ZodType<T>): Promise<T> {
  const raw = await readRawBody(req);
  let parsed: unknown;
  try {
    parsed = raw ? JSON.parse(raw) : {};
  } catch {
    throw new HttpError(400, "Request body must be valid JSON.");
  }

  const result = schema.safeParse(parsed);
  if (!result.success) {
    throw new HttpError(400, result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join(" "));
  }
  return result.data;
}

function header(req: IncomingMessage, name: string): string | undefined {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

function clientIp(req: IncomingMessage): string {
  const forwarded = header(req, "x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || req.socket.remoteAddress || "unknown";
}

function sendRedirect(res: ServerResponse, location: string, cookie?: string | string[]): void {
  res.writeHead(302, {
    Location: location,
    ...(cookie ? { "Set-Cookie": cookie } : {}),
  });
  res.end();
}

async function sessionUser(db: Database, req: IncomingMessage): Promise<SessionUser | null> {
  const sessionId = parseCookies(header(req, "cookie"))[SESSION_COOKIE];
  return sessionId ? findSessionUser(db, sessionId) : null;
}

async function requireUser(db: Database, req: IncomingMessage): Promise<SessionUser> {
  const user = await sessionUser(db, req);
  if (!user) throw new HttpError(401, "Sign in to continue.");
  return user;
}

async function requireWorkspace(db: Database, req: IncomingMessage, userId: string): Promise<WorkspaceContext> {
  const workspace = await resolveWorkspace(db, userId, header(req, "x-workspace-id"));
  if (!workspace) throw new HttpError(409, "Create a workspace before continuing.");
  return workspace;
}

/** Guide writes can come from the viewer session or a workspace API key (CI). */
async function requireGuideWriter(
  db: Database,
  req: IncomingMessage,
): Promise<{ workspace: WorkspaceContext; userId: string | null }> {
  const apiKey = header(req, "x-4lothru-key");
  if (apiKey) {
    const workspace = await findWorkspaceByApiKey(db, apiKey);
    if (!workspace) throw new HttpError(401, "Invalid API key.");
    return { workspace, userId: null };
  }

  const user = await requireUser(db, req);
  const workspace = await requireWorkspace(db, req, user.id);
  return { workspace, userId: user.id };
}

function requireOwner(workspace: WorkspaceContext): void {
  if (workspace.role !== "owner" && workspace.role !== "admin") {
    throw new HttpError(403, "Only workspace owners and admins can do that.");
  }
}

function requireAdmin(workspace: WorkspaceContext): void {
  if (!isAdminRole(workspace.role)) {
    throw new HttpError(403, "Only workspace owners and admins can do that.");
  }
}

async function dataDbFor(db: Database, workspaceId: string): Promise<Database> {
  try {
    return await getWorkspaceDataDatabase(db, workspaceId);
  } catch (error) {
    if (error instanceof WorkspaceDataError) throw new HttpError(error.status, error.message);
    throw error;
  }
}

function publicApiBase(req: IncomingMessage, env: CloudEnv): string {
  const configured = env.publicApiUrl?.replace(/\/$/, "");
  if (configured) return configured;
  const protocol = header(req, "x-forwarded-proto") ?? "http";
  return `${protocol}://${header(req, "host") ?? `localhost:${env.port}`}`;
}

async function mePayload(db: Database, user: SessionUser): Promise<MePayload> {
  return { user, workspaces: await listWorkspaces(db, user.id) };
}

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(200),
  name: z.string().min(1).max(100).optional(),
  workspaceName: z.string().min(1).max(100).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(200),
});

const workspaceSchema = z.object({
  name: z.string().min(1).max(100),
});

const workspaceDatabaseSchema = z.object({
  databaseUrl: z.string().min(1).max(4000),
});

const checkoutSchema = z.object({
  plan: z.enum(["team", "enterprise"]),
});

const inviteSchema = z.object({
  email: z.string().email(),
  role: z.enum(["admin", "member"]).default("member"),
});

const runSchema = z.object({
  guideId: z.string().min(1),
  release: z.string().min(1),
  recordingEnabled: z.boolean().optional(),
  totalSteps: z.number().int().nonnegative(),
  url: z.string().min(1),
});

const eventSchema = z.object({
  type: z.enum(["step-started", "step-passed", "step-failed", "completed", "exited"]),
  stepId: z.string().optional(),
  stepIndex: z.number().int().nonnegative().optional(),
  detail: z.string().optional(),
  screenshot: z.string().optional(),
});

async function handle(
  req: IncomingMessage,
  res: ServerResponse,
  db: Database,
  env: CloudEnv,
  mail: MailService,
  authLimiter: RateLimiter,
  ingestLimiter: RateLimiter,
): Promise<void> {
  const method = req.method ?? "GET";
  const url = new URL(req.url ?? "/", "http://cloud.local");
  const pathname = url.pathname;

  if (process.env.RATE_LIMIT_DISABLED !== "true") {
    const limitedPath =
      pathname === "/api/auth/login" ||
      pathname === "/api/auth/signup" ||
      pathname === "/api/auth/sso/start" ||
      pathname === "/api/auth/sso/callback";
    const isIngest = method === "POST" && (pathname === "/api/runs" || /^\/api\/runs\/[^/]+\/events$/.test(pathname));
    if (limitedPath || isIngest) {
      const limiter = isIngest ? ingestLimiter : authLimiter;
      const result = limiter.hit(`${clientIp(req)}:${pathname}`);
      if (!result.allowed) {
        sendJson(res, 429, { error: "Too many requests. Try again shortly." }, {
          "Retry-After": String(result.retryAfterSeconds),
        });
        return;
      }
    }
  }

  const isRunIngestPath = pathname === "/api/runs" || /^\/api\/runs\/[^/]+\/events$/.test(pathname);
  const isPublicGuidePath = pathname.startsWith("/api/public/guides/");
  const allowAnyOrigin =
    isPublicGuidePath ||
    (isRunIngestPath && (method === "OPTIONS" || (method === "POST" && Boolean(header(req, "x-4lothru-key")))));
  applyCors(req, res, env, allowAnyOrigin);

  if (method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  if (method === "GET" && pathname === "/api/health") {
    sendJson(res, 200, { ok: true });
    return;
  }

  const publicGuideMatch = pathname.match(/^\/api\/public\/guides\/([^/]+)$/);
  if (method === "GET" && publicGuideMatch) {
    const payload = verifyGuideToken(decodeURIComponent(publicGuideMatch[1]!), env.guideTokenSecret!);
    if (!payload) throw new HttpError(404, "Guide link is invalid or expired.");
    const dataDb = await dataDbFor(db, payload.workspaceId);
    const guide = await getHostedGuide(dataDb, payload.workspaceId, payload.release, payload.guideId);
    if (!guide) throw new HttpError(404, "Guide not found.");
    sendJson(res, 200, guide);
    return;
  }

  if (method === "POST" && pathname === "/api/auth/signup") {
    const body = await readJsonBody(req, signupSchema);
    const email = body.email.trim().toLowerCase();
    const [existing] = await db.query<{ id: string }>("SELECT id FROM users WHERE email = $1 LIMIT 1", [email]);
    if (existing) throw new HttpError(409, "An account with that email already exists.");

    const userId = newId();
    await db.query("INSERT INTO users (id, email, name, password_hash) VALUES ($1, $2, $3, $4)", [
      userId,
      email,
      body.name ?? null,
      hashPassword(body.password),
    ]);

    const workspace = await createWorkspace(db, userId, body.workspaceName ?? `${body.name ?? email.split("@")[0]}'s workspace`);
    await recordAudit(db, {
      workspaceId: workspace.workspace.id,
      userId,
      action: "workspace.created",
      target: workspace.workspace.id,
      detail: { name: workspace.workspace.name, source: "signup" },
    });
    const sessionId = await createSession(db, userId);
    const user: SessionUser = { id: userId, email, name: body.name ?? null };
    sendJson(res, 201, { ...(await mePayload(db, user)), apiKey: workspace.apiKey }, {
      "Set-Cookie": sessionCookie(sessionId, env.secureCookies),
    });
    return;
  }

  if (method === "POST" && pathname === "/api/auth/login") {
    const body = await readJsonBody(req, loginSchema);
    const email = body.email.trim().toLowerCase();
    const [user] = await db.query<SessionUser & { password_hash: string }>(
      "SELECT id, email, name, password_hash FROM users WHERE email = $1 LIMIT 1",
      [email],
    );
    if (!user || !verifyPassword(body.password, user.password_hash)) {
      throw new HttpError(401, "Email or password is incorrect.");
    }
    const sessionId = await createSession(db, user.id);
    sendJson(res, 200, await mePayload(db, { id: user.id, email: user.email, name: user.name }), {
      "Set-Cookie": sessionCookie(sessionId, env.secureCookies),
    });
    return;
  }

  if (method === "POST" && pathname === "/api/auth/logout") {
    const sessionId = parseCookies(header(req, "cookie"))[SESSION_COOKIE];
    if (sessionId) await deleteSession(db, sessionId);
    sendJson(res, 200, { ok: true }, { "Set-Cookie": clearSessionCookie(env.secureCookies) });
    return;
  }

  if (method === "GET" && pathname === "/api/auth/me") {
    const user = await requireUser(db, req);
    sendJson(res, 200, await mePayload(db, user));
    return;
  }

  const ssoConfig = ssoConfigFromEnv();
  if (method === "GET" && pathname === "/api/auth/sso/status") {
    sendJson(res, 200, { configured: ssoConfigured(ssoConfig), name: ssoConfig.name ?? "SSO" });
    return;
  }

  if (method === "GET" && pathname === "/api/auth/sso/start") {
    if (!ssoConfigured(ssoConfig)) throw new HttpError(503, "SSO is not configured on this deployment.");
    const started = await startSso(ssoConfig, env.guideTokenSecret!);
    sendRedirect(res, started.url, started.cookie);
    return;
  }

  if (method === "GET" && pathname === "/api/auth/sso/callback") {
    if (!ssoConfigured(ssoConfig)) throw new HttpError(503, "SSO is not configured on this deployment.");
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const ssoCookie = parseCookies(header(req, "cookie"))[SSO_COOKIE];
    if (!code || !state) {
      sendRedirect(res, `${env.viewerOrigin}/?sso=error`);
      return;
    }

    try {
      const result = await completeSso(db, ssoConfig, env.guideTokenSecret!, code, state, ssoCookie);
      const secureSso = ssoConfig.redirectUri?.startsWith("https://") ?? false;
      sendRedirect(res, env.viewerOrigin, [
        sessionCookie(result.sessionId, env.secureCookies),
        `${SSO_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureSso ? "; Secure" : ""}`,
      ]);
    } catch (error) {
      console.error("4lothru SSO callback failed", error);
      sendRedirect(res, `${env.viewerOrigin}/?sso=error`);
    }
    return;
  }

  if (method === "GET" && pathname === "/api/workspaces") {
    const user = await requireUser(db, req);
    sendJson(res, 200, { workspaces: await listWorkspaces(db, user.id) });
    return;
  }

  if (method === "POST" && pathname === "/api/workspaces") {
    const user = await requireUser(db, req);
    const body = await readJsonBody(req, workspaceSchema);
    const workspace = await createWorkspace(db, user.id, body.name);
    await recordAudit(db, {
      workspaceId: workspace.workspace.id,
      userId: user.id,
      action: "workspace.created",
      target: workspace.workspace.id,
      detail: { name: workspace.workspace.name },
    });
    sendJson(res, 201, workspace);
    return;
  }

  const workspaceDatabaseTestMatch = pathname.match(/^\/api\/workspaces\/([^/]+)\/database\/test$/);
  if (workspaceDatabaseTestMatch && method === "POST") {
    const user = await requireUser(db, req);
    const workspace = await resolveWorkspace(db, user.id, decodeURIComponent(workspaceDatabaseTestMatch[1]!));
    if (!workspace) throw new HttpError(404, "Workspace not found.");
    requireOwner(workspace);
    const body = await readJsonBody(req, workspaceDatabaseSchema);
    try {
      await testWorkspaceDatabase(body.databaseUrl);
    } catch (error) {
      if (error instanceof WorkspaceDataError) throw new HttpError(error.status, error.message);
      throw error;
    }
    sendJson(res, 200, { ok: true });
    return;
  }

  const workspaceDatabaseMatch = pathname.match(/^\/api\/workspaces\/([^/]+)\/database$/);
  if (workspaceDatabaseMatch && method === "GET") {
    const user = await requireUser(db, req);
    const workspace = await resolveWorkspace(db, user.id, decodeURIComponent(workspaceDatabaseMatch[1]!));
    if (!workspace) throw new HttpError(404, "Workspace not found.");
    requireOwner(workspace);
    sendJson(res, 200, await getWorkspaceDatabaseStatus(db, workspace.id));
    return;
  }

  if (workspaceDatabaseMatch && method === "PUT") {
    const user = await requireUser(db, req);
    const workspace = await resolveWorkspace(db, user.id, decodeURIComponent(workspaceDatabaseMatch[1]!));
    if (!workspace) throw new HttpError(404, "Workspace not found.");
    requireOwner(workspace);
    const body = await readJsonBody(req, workspaceDatabaseSchema);

    let status;
    try {
      status = await provisionWorkspaceDatabase(db, workspace.id, body.databaseUrl, env.workspaceDbSecret);
    } catch (error) {
      if (error instanceof WorkspaceDataError) throw new HttpError(error.status, error.message);
      throw error;
    }

    await recordAudit(db, {
      workspaceId: workspace.id,
      userId: user.id,
      action: "workspace.database.connected",
      target: status.schemaName,
      detail: { schemaName: status.schemaName },
    });
    sendJson(res, 200, status);
    return;
  }

  if (method === "GET" && pathname === "/api/guides") {
    const user = await requireUser(db, req);
    const workspace = await requireWorkspace(db, req, user.id);
    const dataDb = await dataDbFor(db, workspace.id);
    sendJson(
      res,
      200,
      await listHostedGuides(dataDb, workspace.id, {
        userId: user.id,
        isAdmin: isAdminRole(workspace.role),
      }),
    );
    return;
  }

  const hostedGuideMatch = pathname.match(/^\/api\/guides\/([^/]+)\/([^/]+)$/);
  if (hostedGuideMatch && method === "GET") {
    const user = await requireUser(db, req);
    const workspace = await requireWorkspace(db, req, user.id);
    const dataDb = await dataDbFor(db, workspace.id);
    const record = await getHostedGuideRecord(
      dataDb,
      workspace.id,
      decodeURIComponent(hostedGuideMatch[1]!),
      decodeURIComponent(hostedGuideMatch[2]!),
    );
    if (!record || !canReadGuide(record, { userId: user.id, isAdmin: isAdminRole(workspace.role) })) {
      throw new HttpError(404, "Guide not found.");
    }
    sendJson(res, 200, record.guide);
    return;
  }

  if (hostedGuideMatch && method === "PUT") {
    const { workspace, userId } = await requireGuideWriter(db, req);
    const release = decodeURIComponent(hostedGuideMatch[1]!);
    const id = decodeURIComponent(hostedGuideMatch[2]!);
    const body = await readJsonBody(req, z.unknown());
    const record = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    const parsed = GuideSchema.safeParse("guide" in record ? record.guide : body);
    if (!parsed.success) {
      throw new HttpError(
        400,
        parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join(" "),
      );
    }
    const guide = parsed.data;
    const visibility: GuideVisibility = record.visibility === "private" ? "private" : "workspace";
    if (guide.id !== id || guide.release !== release) {
      throw new HttpError(400, "Guide id and release must match the URL.");
    }

    const dataDb = await dataDbFor(db, workspace.id);
    const plan = resolvePlan({ plan: workspace.plan, subscriptionStatus: workspace.subscriptionStatus });
    const existing = await getHostedGuideRecord(dataDb, workspace.id, release, id);
    const isAdmin = isAdminRole(workspace.role);
    if (existing && userId && !isAdmin && existing.createdBy !== userId) {
      throw new HttpError(403, "Only the guide creator or a workspace admin can edit this guide.");
    }
    if (!existing && plan.maxGuides !== null) {
      const count = await countHostedGuides(dataDb, workspace.id);
      if (count >= plan.maxGuides) {
        throw new HttpError(403, `The ${plan.name} plan allows ${plan.maxGuides} hosted guides. Upgrade to add more.`);
      }
    }

    const result = await saveHostedGuide(dataDb, workspace.id, guide, {
      createdBy: existing?.createdBy ?? userId,
      visibility,
    });
    await recordAudit(db, {
      workspaceId: workspace.id,
      userId,
      action: result === "created" ? "guide.published" : "guide.updated",
      target: `${release}/${id}`,
    });
    sendJson(res, result === "created" ? 201 : 200, { status: result });
    return;
  }

  if (hostedGuideMatch && method === "DELETE") {
    const { workspace, userId } = await requireGuideWriter(db, req);
    const release = decodeURIComponent(hostedGuideMatch[1]!);
    const id = decodeURIComponent(hostedGuideMatch[2]!);
    const dataDb = await dataDbFor(db, workspace.id);
    const existing = await getHostedGuideRecord(dataDb, workspace.id, release, id);
    if (!existing) throw new HttpError(404, "Guide not found.");
    if (userId && !isAdminRole(workspace.role) && existing.createdBy !== userId) {
      throw new HttpError(403, "Only the guide creator or a workspace admin can delete this guide.");
    }
    const deleted = await deleteHostedGuide(dataDb, workspace.id, release, id);
    if (!deleted) throw new HttpError(404, "Guide not found.");
    await recordAudit(db, {
      workspaceId: workspace.id,
      userId,
      action: "guide.deleted",
      target: `${release}/${id}`,
    });
    sendJson(res, 204, {});
    return;
  }

  const shareMatch = pathname.match(/^\/api\/guides\/([^/]+)\/([^/]+)\/share$/);
  if (shareMatch && method === "POST") {
    const user = await requireUser(db, req);
    const workspace = await requireWorkspace(db, req, user.id);
    const release = decodeURIComponent(shareMatch[1]!);
    const id = decodeURIComponent(shareMatch[2]!);
    const dataDb = await dataDbFor(db, workspace.id);
    const record = await getHostedGuideRecord(dataDb, workspace.id, release, id);
    if (!record || !canReadGuide(record, { userId: user.id, isAdmin: isAdminRole(workspace.role) })) {
      throw new HttpError(404, "Guide not found.");
    }
    const token = createGuideToken({ workspaceId: workspace.id, release, guideId: id }, env.guideTokenSecret!);
    await recordAudit(db, {
      workspaceId: workspace.id,
      userId: user.id,
      action: "guide.shared",
      target: `${release}/${id}`,
    });
    sendJson(res, 200, { url: `${publicApiBase(req, env)}/api/public/guides/${encodeURIComponent(token)}` });
    return;
  }

  const apiKeyMatch = pathname.match(/^\/api\/workspaces\/([^/]+)\/key$/);
  if (method === "GET" && apiKeyMatch) {
    const user = await requireUser(db, req);
    const workspace = await resolveWorkspace(db, user.id, decodeURIComponent(apiKeyMatch[1]!));
    if (!workspace) throw new HttpError(404, "Workspace not found.");
    requireOwner(workspace);
    const apiKey = await getWorkspaceApiKey(db, workspace.id);
    sendJson(res, 200, { apiKey });
    return;
  }

  const membersMatch = pathname.match(/^\/api\/workspaces\/([^/]+)\/members$/);
  if (membersMatch && method === "GET") {
    const user = await requireUser(db, req);
    const workspace = await resolveWorkspace(db, user.id, decodeURIComponent(membersMatch[1]!));
    if (!workspace) throw new HttpError(404, "Workspace not found.");
    sendJson(res, 200, {
      members: await listMembers(db, workspace.id),
      invites: isAdminRole(workspace.role) ? await listInvites(db, workspace.id) : [],
    });
    return;
  }

  const inviteMatch = pathname.match(/^\/api\/workspaces\/([^/]+)\/invites$/);
  if (inviteMatch && method === "POST") {
    const user = await requireUser(db, req);
    const workspace = await resolveWorkspace(db, user.id, decodeURIComponent(inviteMatch[1]!));
    if (!workspace) throw new HttpError(404, "Workspace not found.");
    requireAdmin(workspace);
    const plan = resolvePlan({ plan: workspace.plan, subscriptionStatus: workspace.subscriptionStatus });
    const members = await listMembers(db, workspace.id);
    const invites = await listInvites(db, workspace.id);
    if (plan.maxMembers !== null && members.length + invites.length >= plan.maxMembers) {
      throw new HttpError(403, `The ${plan.name} plan allows ${plan.maxMembers} members. Upgrade to invite more.`);
    }

    const body = await readJsonBody(req, inviteSchema);
    const result = await inviteMember(
      db,
      workspace.id,
      body.email,
      body.role as MemberRole,
      user.id,
    );
    await recordAudit(db, {
      workspaceId: workspace.id,
      userId: user.id,
      action: result.kind === "member" ? "member.added" : "member.invited",
      target: body.email.trim().toLowerCase(),
      detail: { role: body.role },
    });

    let emailSent = false;
    if (result.kind === "invite") {
      try {
        emailSent = await mail.sendInvite({
          to: result.invite.email,
          workspaceName: workspace.name,
          inviterEmail: user.email,
          role: result.invite.role,
          inviteUrl: `${env.viewerOrigin.replace(/\/$/, "")}/invite/${result.invite.token}`,
        });
      } catch (error) {
        console.error("4lothru invite email failed", error);
      }
    }
    sendJson(res, 201, { ...result, emailSent });
    return;
  }

  const memberMatch = pathname.match(/^\/api\/workspaces\/([^/]+)\/members\/([^/]+)$/);
  if (memberMatch && method === "DELETE") {
    const user = await requireUser(db, req);
    const workspace = await resolveWorkspace(db, user.id, decodeURIComponent(memberMatch[1]!));
    if (!workspace) throw new HttpError(404, "Workspace not found.");
    requireAdmin(workspace);
    const targetUserId = decodeURIComponent(memberMatch[2]!);
    const role = await getMemberRole(db, workspace.id, targetUserId);
    if (role === "owner" && (await countOwners(db, workspace.id)) <= 1) {
      throw new HttpError(403, "A workspace must keep at least one owner.");
    }
    const removed = await removeMember(db, workspace.id, targetUserId);
    if (!removed) throw new HttpError(404, "Member not found.");
    await recordAudit(db, {
      workspaceId: workspace.id,
      userId: user.id,
      action: "member.removed",
      target: targetUserId,
    });
    sendJson(res, 204, {});
    return;
  }

  const auditMatch = pathname.match(/^\/api\/workspaces\/([^/]+)\/audit$/);
  if (auditMatch && method === "GET") {
    const user = await requireUser(db, req);
    const workspace = await resolveWorkspace(db, user.id, decodeURIComponent(auditMatch[1]!));
    if (!workspace) throw new HttpError(404, "Workspace not found.");
    requireAdmin(workspace);
    sendJson(res, 200, await listAudit(db, workspace.id));
    return;
  }

  const acceptInviteMatch = pathname.match(/^\/api\/invites\/([^/]+)\/accept$/);
  if (acceptInviteMatch && method === "POST") {
    const user = await requireUser(db, req);
    const result = await acceptInvite(db, decodeURIComponent(acceptInviteMatch[1]!), user);
    if (!result) throw new HttpError(404, "Invite is invalid, expired, or belongs to another email.");
    await recordAudit(db, {
      workspaceId: result.workspaceId,
      userId: user.id,
      action: "member.joined",
      target: user.email,
    });
    sendJson(res, 200, result);
    return;
  }

  if (method === "GET" && pathname === "/api/billing") {
    const user = await requireUser(db, req);
    const workspace = await requireWorkspace(db, req, user.id);
    const dataDb = await getWorkspaceDataDatabase(db, workspace.id).catch(() => null);
    sendJson(res, 200, {
      ...(await getBillingStatus(db, dataDb, workspace, env)),
      plans: planCatalog(),
      configured: billingConfigured(env),
    });
    return;
  }

  if (method === "POST" && pathname === "/api/billing/checkout") {
    const user = await requireUser(db, req);
    const workspace = await requireWorkspace(db, req, user.id);
    requireOwner(workspace);
    const body = await readJsonBody(req, checkoutSchema);
    if (!billingConfigured(env)) throw new HttpError(503, "Billing is not configured on this deployment.");
    const url = await createCheckoutUrl(db, workspace, user.email, body.plan as PlanId, env);
    await recordAudit(db, {
      workspaceId: workspace.id,
      userId: user.id,
      action: "billing.checkout_started",
      target: body.plan,
    });
    sendJson(res, 200, { url });
    return;
  }

  if (method === "POST" && pathname === "/api/billing/portal") {
    const user = await requireUser(db, req);
    const workspace = await requireWorkspace(db, req, user.id);
    requireOwner(workspace);
    if (!billingConfigured(env)) throw new HttpError(503, "Billing is not configured on this deployment.");
    const url = await createPortalUrl(workspace, env);
    await recordAudit(db, {
      workspaceId: workspace.id,
      userId: user.id,
      action: "billing.portal_opened",
    });
    sendJson(res, 200, { url });
    return;
  }

  if (method === "POST" && pathname === "/api/billing/webhook") {
    const raw = await readRawBody(req);
    const status = await handleStripeWebhook(db, raw, header(req, "stripe-signature"), env);
    sendJson(res, status, { received: status === 200 });
    return;
  }

  if (method === "POST" && pathname === "/api/runs") {
    const apiKey = header(req, "x-4lothru-key");
    if (!apiKey) throw new HttpError(401, "Missing API key.");
    const workspace = await findWorkspaceByApiKey(db, apiKey);
    if (!workspace) throw new HttpError(401, "Invalid API key.");
    const body = await readJsonBody(req, runSchema);
    const dataDb = await dataDbFor(db, workspace.id);
    const runId = await createRun(dataDb, workspace.id, {
      guideId: body.guideId,
      release: body.release,
      recordingEnabled: body.recordingEnabled === true,
      totalSteps: body.totalSteps,
      url: body.url,
    });
    sendJson(res, 201, { id: runId });
    return;
  }

  const eventMatch = pathname.match(/^\/api\/runs\/([^/]+)\/events$/);
  if (method === "POST" && eventMatch) {
    const apiKey = header(req, "x-4lothru-key");
    if (!apiKey) throw new HttpError(401, "Missing API key.");
    const workspace = await findWorkspaceByApiKey(db, apiKey);
    if (!workspace) throw new HttpError(401, "Invalid API key.");
    const body = await readJsonBody(req, eventSchema);
    const dataDb = await dataDbFor(db, workspace.id);
    const accepted = await ingestRunEvent(dataDb, workspace.id, decodeURIComponent(eventMatch[1]!), body as IngestEvent);
    if (!accepted) throw new HttpError(404, "Run not found.");
    sendJson(res, 204, {});
    return;
  }

  const runMatch = pathname.match(/^\/api\/runs\/([^/]+)$/);
  if (runMatch && method === "GET") {
    const user = await requireUser(db, req);
    const workspace = await requireWorkspace(db, req, user.id);
    const dataDb = await dataDbFor(db, workspace.id);
    const run = await getRun(dataDb, workspace.id, decodeURIComponent(runMatch[1]!));
    if (!run) throw new HttpError(404, "Run not found.");
    sendJson(res, 200, run);
    return;
  }

  if (runMatch && method === "DELETE") {
    const user = await requireUser(db, req);
    const workspace = await requireWorkspace(db, req, user.id);
    const dataDb = await dataDbFor(db, workspace.id);
    const deleted = await deleteRun(dataDb, workspace.id, decodeURIComponent(runMatch[1]!));
    if (!deleted) throw new HttpError(404, "Run not found.");
    await recordAudit(db, {
      workspaceId: workspace.id,
      userId: user.id,
      action: "run.deleted",
      target: decodeURIComponent(runMatch[1]!),
    });
    sendJson(res, 204, {});
    return;
  }

  const guideRunsMatch = pathname.match(/^\/api\/guides\/([^/]+)\/([^/]+)\/runs$/);
  if (guideRunsMatch && method === "GET") {
    const user = await requireUser(db, req);
    const workspace = await requireWorkspace(db, req, user.id);
    const plan = resolvePlan({ plan: workspace.plan, subscriptionStatus: workspace.subscriptionStatus });
    const cutoff = retentionCutoff(plan);
    const dataDb = await dataDbFor(db, workspace.id);
    sendJson(
      res,
      200,
      await listGuideRuns(
        dataDb,
        workspace.id,
        decodeURIComponent(guideRunsMatch[1]!),
        decodeURIComponent(guideRunsMatch[2]!),
        cutoff,
      ),
    );
    return;
  }

  if (method === "GET" && pathname === "/api/guides/health") {
    const user = await requireUser(db, req);
    const workspace = await requireWorkspace(db, req, user.id);
    const plan = resolvePlan({ plan: workspace.plan, subscriptionStatus: workspace.subscriptionStatus });
    const dataDb = await dataDbFor(db, workspace.id);
    sendJson(res, 200, await listGuideHealth(dataDb, workspace.id, retentionCutoff(plan)));
    return;
  }

  sendJson(res, 404, { error: "Not found" });
}

export function createCloudServer(options: CloudServerOptions): Server {
  const env = envWithDefaults(options.env);
  const mail = new MailService();
  const authLimiter = new RateLimiter(30, 60_000);
  const ingestLimiter = new RateLimiter(300, 60_000);
  const server = createServer((req, res) => {
    void handle(req, res, options.db, env, mail, authLimiter, ingestLimiter).catch((error) => {
      if (res.headersSent) {
        res.end();
        return;
      }
      if (error instanceof HttpError) {
        sendJson(res, error.status, { error: error.message });
        return;
      }
      console.error(error);
      sendJson(res, 500, { error: "Internal server error" });
    });
  });
  const cleanup = setInterval(() => {
    authLimiter.cleanup();
    ingestLimiter.cleanup();
  }, 10 * 60 * 1000);
  cleanup.unref?.();
  server.once("close", () => clearInterval(cleanup));
  return server;
}

export async function startCloudServer(options: Partial<CloudServerOptions> = {}): Promise<{
  server: Server;
  db: Database;
  env: CloudEnv;
  url: string;
}> {
  const db = options.db ?? (await createDatabase());
  await migrate(db, SCHEMA_STATEMENTS);
  const env = envWithDefaults(options.env ?? {});
  const server = createCloudServer({ db, env });
  const stopMaintenance = startMaintenance(db);
  server.once("close", stopMaintenance);
  await new Promise<void>((resolve) => server.listen(env.port, env.host, resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : env.port;
  return { server, db, env, url: `http://localhost:${port}` };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const started = await startCloudServer();
  console.log(`4lothru cloud API listening on ${started.url}`);
  console.log(`Viewer origin: ${started.env.viewerOrigin}`);
  console.log(`Billing configured: ${billingConfigured(started.env) ? "yes" : "no"}`);

  const shutdown = () => {
    started.server.close(() => {
      void started.db.close().finally(() => process.exit(0));
    });
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

export { PLANS, resolvePlan, retentionCutoff, countMembers };
