import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, migrate, type Database } from "./db.js";
import { SCHEMA_STATEMENTS } from "./schema.js";
import { createCloudServer } from "./server.js";

let db: Database;
let server: Server;
let baseUrl: string;

async function api(
  path: string,
  options: { method?: string; body?: unknown; cookie?: string; workspaceId?: string; apiKey?: string } = {},
): Promise<Response> {
  const headers = new Headers();
  if (options.body !== undefined) headers.set("content-type", "application/json");
  if (options.cookie) headers.set("cookie", options.cookie);
  if (options.workspaceId) headers.set("x-workspace-id", options.workspaceId);
  if (options.apiKey) headers.set("x-4lothru-key", options.apiKey);

  return fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
}

function cookieFrom(response: Response): string {
  const value = response.headers.get("set-cookie");
  if (!value) throw new Error("Response did not set a cookie.");
  return value.split(";")[0]!;
}

function hostedGuide(id: string, release = "R1") {
  return {
    id,
    title: `Guide ${id}`,
    application: "demo-bank",
    release,
    start: { url: "http://localhost:3001/payments/new" },
    steps: [
      {
        id: "verify",
        action: "verify",
        target: { text: "Ready" },
        instruction: "Verify readiness.",
      },
    ],
  };
}

beforeAll(async () => {
  db = await createDatabase({ memory: true });
  await migrate(db, SCHEMA_STATEMENTS);
  server = createCloudServer({ db, env: { viewerOrigin: "http://localhost:5173" } });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await db.close();
});

describe("cloud API", () => {
  it("signs up a user, creates a workspace and API key", async () => {
    const response = await api("/api/auth/signup", {
      method: "POST",
      body: {
        email: "Owner@Example.com",
        password: "password123",
        name: "Owner",
        workspaceName: "Acme QA",
      },
    });

    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      user: { email: string };
      workspaces: Array<{ id: string; name: string; role: string }>;
      apiKey: string;
    };
    expect(body.user.email).toBe("owner@example.com");
    expect(body.workspaces).toHaveLength(1);
    expect(body.workspaces[0]).toMatchObject({ name: "Acme QA", role: "owner" });
    expect(body.apiKey).toMatch(/^4l_/);
  });

  it("requires a session for management endpoints", async () => {
    expect((await api("/api/auth/me")).status).toBe(401);
    expect((await api("/api/billing")).status).toBe(401);
    expect((await api("/api/guides/health")).status).toBe(401);
  });

  it("logs in, lists the workspace and reports free billing limits", async () => {
    const login = await api("/api/auth/login", {
      method: "POST",
      body: { email: "owner@example.com", password: "password123" },
    });
    expect(login.status).toBe(200);
    const cookie = cookieFrom(login);
    const me = (await (await api("/api/auth/me", { cookie })).json()) as {
      workspaces: Array<{ id: string }>;
    };
    const workspaceId = me.workspaces[0]!.id;

    const billing = await api("/api/billing", { cookie, workspaceId });
    expect(billing.status).toBe(200);
    expect(await billing.json()).toMatchObject({
      plan: { id: "free" },
      configured: false,
      usage: { members: 1, guides: 0, runs: 0 },
    });

    const checkout = await api("/api/billing/checkout", {
      method: "POST",
      cookie,
      workspaceId,
      body: { plan: "team" },
    });
    expect(checkout.status).toBe(503);
  });

  it("reports and validates workspace database configuration", async () => {
    const login = await api("/api/auth/login", {
      method: "POST",
      body: { email: "owner@example.com", password: "password123" },
    });
    const cookie = cookieFrom(login);
    const me = (await (await api("/api/auth/me", { cookie })).json()) as {
      workspaces: Array<{ id: string }>;
    };
    const workspaceId = me.workspaces[0]!.id;

    const status = await api(`/api/workspaces/${workspaceId}/database`, { cookie, workspaceId });
    expect(status.status).toBe(200);
    expect(await status.json()).toMatchObject({ configured: false, status: null });

    const invalid = await api(`/api/workspaces/${workspaceId}/database/test`, {
      method: "POST",
      cookie,
      workspaceId,
      body: { databaseUrl: "not-a-postgres-url" },
    });
    expect(invalid.status).toBe(400);
  });

  it("ingests runs with an API key and scopes reads to the workspace", async () => {
    const login = await api("/api/auth/login", {
      method: "POST",
      body: { email: "owner@example.com", password: "password123" },
    });
    const cookie = cookieFrom(login);
    const me = (await (await api("/api/auth/me", { cookie })).json()) as {
      workspaces: Array<{ id: string }>;
    };
    const workspaceId = me.workspaces[0]!.id;

    const signup = await api("/api/auth/signup", {
      method: "POST",
      body: { email: "other@example.com", password: "password123", workspaceName: "Other" },
    });
    const other = (await signup.json()) as { apiKey: string; workspaces: Array<{ id: string }> };
    const otherCookie = cookieFrom(signup);
    const otherWorkspaceId = other.workspaces[0]!.id;

    const created = await api("/api/runs", {
      method: "POST",
      apiKey: other.apiKey,
      body: {
        guideId: "PAY-1",
        release: "2026.08.26",
        totalSteps: 1,
        url: "https://app.example.com/payments/new",
      },
    });
    expect(created.status).toBe(201);
    const { id: runId } = (await created.json()) as { id: string };

    for (const event of [
      { type: "step-started", stepId: "amount", stepIndex: 0 },
      { type: "step-passed", stepId: "amount", stepIndex: 0 },
      { type: "completed" },
    ]) {
      const response = await api(`/api/runs/${runId}/events`, {
        method: "POST",
        apiKey: other.apiKey,
        body: event,
      });
      expect(response.status).toBe(204);
    }

    const run = await api(`/api/runs/${runId}`, { cookie: otherCookie, workspaceId: otherWorkspaceId });
    expect(run.status).toBe(200);
    const runBody = (await run.json()) as { status: string; steps: Array<{ status: string }> };
    expect(runBody.status).toBe("passed");
    expect(runBody.steps).toHaveLength(2);
    expect(runBody.steps).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ status: "running" }),
        expect.objectContaining({ status: "passed" }),
      ]),
    );

    const health = await api("/api/guides/health", { cookie: otherCookie, workspaceId: otherWorkspaceId });
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual([
      expect.objectContaining({ guideId: "PAY-1", totalRuns: 1, passedRuns: 1, failedRuns: 0 }),
    ]);

    // The first workspace cannot read another workspace's run.
    expect((await api(`/api/runs/${runId}`, { cookie, workspaceId })).status).toBe(404);
    expect(
      (await api("/api/guides/2026.08.26/PAY-1/runs", { cookie, workspaceId })).status,
    ).toBe(200);
    expect(await (await api("/api/guides/2026.08.26/PAY-1/runs", { cookie, workspaceId })).json()).toEqual([]);
  });

  it("stores hosted guides and shares a signed public link", async () => {
    const login = await api("/api/auth/login", {
      method: "POST",
      body: { email: "owner@example.com", password: "password123" },
    });
    const cookie = cookieFrom(login);
    const me = (await (await api("/api/auth/me", { cookie })).json()) as { workspaces: Array<{ id: string }> };
    const workspaceId = me.workspaces[0]!.id;

    const first = await api("/api/guides/R1/HOST-1", {
      method: "PUT",
      cookie,
      workspaceId,
      body: hostedGuide("HOST-1"),
    });
    expect(first.status).toBe(201);

    const second = await api("/api/guides/R1/HOST-1", {
      method: "PUT",
      cookie,
      workspaceId,
      body: hostedGuide("HOST-1"),
    });
    expect(second.status).toBe(200);

    const catalog = (await (await api("/api/guides", { cookie, workspaceId })).json()) as Array<{ id: string }>;
    expect(catalog.some((guide) => guide.id === "HOST-1")).toBe(true);

    const full = (await (await api("/api/guides/R1/HOST-1", { cookie, workspaceId })).json()) as { id: string };
    expect(full.id).toBe("HOST-1");

    const share = await api("/api/guides/R1/HOST-1/share", { method: "POST", cookie, workspaceId });
    expect(share.status).toBe(200);
    const { url } = (await share.json()) as { url: string };
    const publicResponse = await fetch(url);
    expect(publicResponse.status).toBe(200);
    expect(((await publicResponse.json()) as { id: string }).id).toBe("HOST-1");
  });

  it("enforces the free plan guide limit", async () => {
    const signup = await api("/api/auth/signup", {
      method: "POST",
      body: { email: "limited@example.com", password: "password123", workspaceName: "Limited" },
    });
    const cookie = cookieFrom(signup);
    const body = (await signup.json()) as { workspaces: Array<{ id: string }> };
    const workspaceId = body.workspaces[0]!.id;

    for (const id of ["LIMIT-1", "LIMIT-2", "LIMIT-3"]) {
      const response = await api(`/api/guides/LIMITS/${id}`, {
        method: "PUT",
        cookie,
        workspaceId,
        body: hostedGuide(id, "LIMITS"),
      });
      expect(response.status).toBe(201);
    }

    const overLimit = await api("/api/guides/LIMITS/LIMIT-4", {
      method: "PUT",
      cookie,
      workspaceId,
      body: hostedGuide("LIMIT-4", "LIMITS"),
    });
    expect(overLimit.status).toBe(403);
  });

  it("invites members, records audit entries and removes members", async () => {
    const login = await api("/api/auth/login", {
      method: "POST",
      body: { email: "owner@example.com", password: "password123" },
    });
    const cookie = cookieFrom(login);
    const me = (await (await api("/api/auth/me", { cookie })).json()) as { workspaces: Array<{ id: string }> };
    const workspaceId = me.workspaces[0]!.id;

    await db.query("UPDATE workspaces SET plan = 'team', subscription_status = 'active' WHERE id = $1", [
      workspaceId,
    ]);

    const invitee = await api("/api/auth/signup", {
      method: "POST",
      body: { email: "invitee@example.com", password: "password123", workspaceName: "Invitee" },
    });
    expect(invitee.status).toBe(201);
    const inviteeBody = (await invitee.json()) as { user: { id: string } };

    const invite = await api(`/api/workspaces/${workspaceId}/invites`, {
      method: "POST",
      cookie,
      workspaceId,
      body: { email: "invitee@example.com", role: "member" },
    });
    expect(invite.status).toBe(201);
    const inviteResult = (await invite.json()) as { kind: string; member: { userId: string } };
    expect(inviteResult.kind).toBe("member");

    const members = (await (await api(`/api/workspaces/${workspaceId}/members`, { cookie, workspaceId })).json()) as {
      members: Array<{ userId: string }>;
    };
    expect(members.members).toHaveLength(2);

    const audit = (await (await api(`/api/workspaces/${workspaceId}/audit`, { cookie, workspaceId })).json()) as Array<{
      action: string;
    }>;
    expect(audit.some((entry) => entry.action === "member.added")).toBe(true);

    const removed = await api(`/api/workspaces/${workspaceId}/members/${inviteeBody.user.id}`, {
      method: "DELETE",
      cookie,
      workspaceId,
    });
    expect(removed.status).toBe(204);
    const after = (await (await api(`/api/workspaces/${workspaceId}/members`, { cookie, workspaceId })).json()) as {
      members: Array<{ userId: string }>;
    };
    expect(after.members).toHaveLength(1);
  });

  it("hides private guides from non-admin members", async () => {
    const ownerLogin = await api("/api/auth/login", {
      method: "POST",
      body: { email: "owner@example.com", password: "password123" },
    });
    const ownerCookie = cookieFrom(ownerLogin);
    const ownerMe = (await (await api("/api/auth/me", { cookie: ownerCookie })).json()) as {
      workspaces: Array<{ id: string }>;
    };
    const workspaceId = ownerMe.workspaces[0]!.id;
    await db.query("UPDATE workspaces SET plan = 'team', subscription_status = 'active' WHERE id = $1", [
      workspaceId,
    ]);

    const readerSignup = await api("/api/auth/signup", {
      method: "POST",
      body: { email: "reader@example.com", password: "password123", workspaceName: "Reader" },
    });
    expect(readerSignup.status).toBe(201);

    const invite = await api(`/api/workspaces/${workspaceId}/invites`, {
      method: "POST",
      cookie: ownerCookie,
      workspaceId,
      body: { email: "reader@example.com", role: "member" },
    });
    expect(invite.status).toBe(201);

    const privateGuide = await api("/api/guides/PRIV/PRIVATE", {
      method: "PUT",
      cookie: ownerCookie,
      workspaceId,
      body: { guide: hostedGuide("PRIVATE", "PRIV"), visibility: "private" },
    });
    expect(privateGuide.status).toBe(201);

    const readerLogin = await api("/api/auth/login", {
      method: "POST",
      body: { email: "reader@example.com", password: "password123" },
    });
    const readerCookie = cookieFrom(readerLogin);

    const catalog = (await (
      await api("/api/guides", { cookie: readerCookie, workspaceId })
    ).json()) as Array<{ id: string }>;
    expect(catalog.some((guide) => guide.id === "PRIVATE")).toBe(false);
    expect((await api("/api/guides/PRIV/PRIVATE", { cookie: readerCookie, workspaceId })).status).toBe(404);
    expect((await api("/api/guides/PRIV/PRIVATE", { cookie: ownerCookie, workspaceId })).status).toBe(200);

    const denied = await api("/api/guides/PRIV/PRIVATE", {
      method: "PUT",
      cookie: readerCookie,
      workspaceId,
      body: hostedGuide("PRIVATE", "PRIV"),
    });
    expect(denied.status).toBe(403);
  });

  it("rejects invalid API keys", async () => {
    const response = await api("/api/runs", {
      method: "POST",
      apiKey: "4l_invalid",
      body: { guideId: "X", release: "R", totalSteps: 1, url: "https://app.example.com" },
    });
    expect(response.status).toBe(401);
  });

  it("logs out and clears the session", async () => {
    const login = await api("/api/auth/login", {
      method: "POST",
      body: { email: "owner@example.com", password: "password123" },
    });
    const cookie = cookieFrom(login);
    const logout = await api("/api/auth/logout", { method: "POST", cookie });
    expect(logout.status).toBe(200);
    expect(logout.headers.get("set-cookie")).toContain("Max-Age=0");
    expect((await api("/api/auth/me", { cookie })).status).toBe(401);
  });
});
