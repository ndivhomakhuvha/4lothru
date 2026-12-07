export const CLOUD_MODE = import.meta.env.VITE_CLOUD_MODE === "true";
const WORKSPACE_KEY = "4lothru:workspace";

export interface CloudUser {
  id: string;
  email: string;
  name: string | null;
}

export interface CloudWorkspace {
  id: string;
  name: string;
  slug: string;
  plan: string;
  subscriptionStatus: string;
  currentPeriodEnd: string | null;
  role: string;
  createdAt: string;
}

export interface Me {
  user: CloudUser;
  workspaces: CloudWorkspace[];
}

export interface BillingPlan {
  id: string;
  name: string;
  description: string;
  maxMembers: number | null;
  maxGuides: number | null;
  retentionDays: number;
  scheduledChecks: boolean;
  priceLabel: string;
}

export interface BillingStatus {
  plan: BillingPlan;
  subscriptionStatus: string;
  currentPeriodEnd: string | null;
  configured: boolean;
  plans: BillingPlan[];
  usage: { members: number; guides: number; runs: number };
}

export interface CloudMember {
  userId: string;
  email: string;
  name: string | null;
  role: string;
  createdAt: string;
}

export interface CloudInvite {
  id: string;
  email: string;
  role: string;
  token: string;
  expiresAt: string;
  acceptedAt: string | null;
  createdAt: string;
}

export interface AuditEntry {
  id: string;
  action: string;
  target: string | null;
  detail: Record<string, unknown> | null;
  createdAt: string;
  userId: string | null;
  userEmail: string | null;
}

export function activeWorkspaceId(): string | null {
  return localStorage.getItem(WORKSPACE_KEY);
}

export function setActiveWorkspaceId(id: string): void {
  localStorage.setItem(WORKSPACE_KEY, id);
}

export function clearActiveWorkspace(): void {
  localStorage.removeItem(WORKSPACE_KEY);
}

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const workspaceId = activeWorkspaceId();
  if (workspaceId) headers.set("x-workspace-id", workspaceId);
  return fetch(path, {
    ...init,
    credentials: "include",
    headers,
  });
}

async function json<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = await response.json().catch(() => ({}) as { error?: string });
    throw new Error((body as { error?: string }).error ?? `Request failed with ${response.status}.`);
  }
  return response.json() as Promise<T>;
}

export async function loadMe(): Promise<Me | null> {
  const response = await apiFetch("/api/auth/me");
  if (response.status === 401) return null;
  return json<Me>(response);
}

export async function login(email: string, password: string): Promise<Me> {
  const response = await apiFetch("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  return json<Me>(response);
}

export async function signup(input: {
  email: string;
  password: string;
  name?: string;
  workspaceName?: string;
}): Promise<Me> {
  const response = await apiFetch("/api/auth/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  return json<Me>(response);
}

export async function logout(): Promise<void> {
  await apiFetch("/api/auth/logout", { method: "POST" });
  clearActiveWorkspace();
}

export async function loadBilling(): Promise<BillingStatus> {
  return json<BillingStatus>(await apiFetch("/api/billing"));
}

export interface WorkspaceDatabaseStatus {
  configured: boolean;
  status: "active" | "error" | null;
  schemaName: string | null;
  lastCheckedAt: string | null;
  lastError: string | null;
}

export async function loadWorkspaceDatabase(workspaceId: string): Promise<WorkspaceDatabaseStatus> {
  return json<WorkspaceDatabaseStatus>(
    await apiFetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/database`),
  );
}

export async function testWorkspaceDatabase(workspaceId: string, databaseUrl: string): Promise<void> {
  const response = await apiFetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/database/test`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ databaseUrl }),
  });
  await json<{ ok: boolean }>(response);
}

export async function connectWorkspaceDatabase(
  workspaceId: string,
  databaseUrl: string,
): Promise<WorkspaceDatabaseStatus> {
  const response = await apiFetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/database`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ databaseUrl }),
  });
  return json<WorkspaceDatabaseStatus>(response);
}

export async function loadWorkspaceApiKey(): Promise<string | null> {
  const workspaceId = activeWorkspaceId();
  if (!workspaceId) return null;
  const response = await apiFetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/key`);
  if (!response.ok) return null;
  const body = (await response.json()) as { apiKey?: string | null };
  return body.apiKey ?? null;
}

export async function loadGuideShareUrl(release: string, guideId: string): Promise<string | null> {
  const response = await apiFetch(
    `/api/guides/${encodeURIComponent(release)}/${encodeURIComponent(guideId)}/share`,
    { method: "POST" },
  );
  if (!response.ok) return null;
  const body = (await response.json()) as { url?: string };
  return body.url ?? null;
}

export async function startCheckout(plan: "team" | "enterprise"): Promise<string> {
  const response = await apiFetch("/api/billing/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ plan }),
  });
  const body = await json<{ url: string }>(response);
  return body.url;
}

export async function openBillingPortal(): Promise<string> {
  const response = await apiFetch("/api/billing/portal", { method: "POST" });
  const body = await json<{ url: string }>(response);
  return body.url;
}

export function chooseWorkspace(me: Me): CloudWorkspace | null {
  const stored = activeWorkspaceId();
  const workspace = me.workspaces.find((entry) => entry.id === stored) ?? me.workspaces[0] ?? null;
  if (workspace) setActiveWorkspaceId(workspace.id);
  return workspace;
}

function workspacePath(suffix: string): string {
  const workspaceId = activeWorkspaceId();
  if (!workspaceId) throw new Error("Select a workspace first.");
  return `/api/workspaces/${encodeURIComponent(workspaceId)}${suffix}`;
}

export async function loadMembers(): Promise<{ members: CloudMember[]; invites: CloudInvite[] }> {
  return json(await apiFetch(workspacePath("/members")));
}

export async function inviteMember(
  email: string,
  role: "admin" | "member",
): Promise<
  | { kind: "member"; member: CloudMember; emailSent?: boolean }
  | { kind: "invite"; invite: CloudInvite; emailSent?: boolean }
> {
  const response = await apiFetch(workspacePath("/invites"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, role }),
  });
  return json(response);
}

export async function removeMember(userId: string): Promise<void> {
  const response = await apiFetch(
    workspacePath(`/members/${encodeURIComponent(userId)}`),
    { method: "DELETE" },
  );
  if (!response.ok) throw new Error(`Remove failed with ${response.status}.`);
}

export async function acceptInvite(token: string): Promise<{ workspaceId: string }> {
  return json<{ workspaceId: string }>(
    await apiFetch(`/api/invites/${encodeURIComponent(token)}/accept`, { method: "POST" }),
  );
}

export async function loadAudit(): Promise<AuditEntry[]> {
  return json(await apiFetch(workspacePath("/audit")));
}
