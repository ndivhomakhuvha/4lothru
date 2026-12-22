import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startApiServer, type ApiServerHandle } from "./api.js";

const tempDirectories: string[] = [];
const servers: ApiServerHandle[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) await server.close();
  for (const directory of tempDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("local file API", () => {
  it("writes, renames, and deletes guide YAML in guides/releases", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "4lothru-api-"));
    tempDirectories.push(cwd);
    const server = await startApiServer({ cwd, port: 0 });
    servers.push(server);

    const health = await fetch(`${server.url}/__4lothru/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ ok: true, guidesRoot: "guides/releases" });

    const yaml = [
      "id: API-1",
      "title: API guide",
      "application: demo",
      "release: 2099.01.01",
      "start:",
      "  url: http://localhost:3000/",
      "steps:",
      "  - id: verify",
      "    action: verify",
      "    target:",
      "      text: Ready",
      "    instruction: Verify ready.",
      "",
    ].join("\n");

    const write = await fetch(`${server.url}/__4lothru/guides`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ release: "2099.01.01", id: "API-1", yaml }),
    });
    expect(write.status).toBe(200);
    expect(await write.json()).toMatchObject({ path: "guides/releases/2099.01.01/API-1.yaml" });
    const file = path.join(cwd, "guides", "releases", "2099.01.01", "API-1.yaml");
    expect(readFileSync(file, "utf8")).toContain("id: API-1");

    const rename = await fetch(`${server.url}/__4lothru/releases/2099.01.01`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ release: "2099.02.02" }),
    });
    expect(rename.status).toBe(200);
    const renamedFile = path.join(cwd, "guides", "releases", "2099.02.02", "API-1.yaml");
    expect(readFileSync(renamedFile, "utf8")).toContain("release: 2099.02.02");

    const removeGuide = await fetch(`${server.url}/__4lothru/guides/2099.02.02/API-1`, {
      method: "DELETE",
    });
    expect(removeGuide.status).toBe(200);
    expect(existsSync(renamedFile)).toBe(false);

    const removeRelease = await fetch(`${server.url}/__4lothru/releases/2099.02.02`, {
      method: "DELETE",
    });
    expect(removeRelease.status).toBe(200);
    expect(existsSync(path.join(cwd, "guides", "releases", "2099.02.02"))).toBe(false);
  });

  it("writes and deletes evidence JSON in evidence/<release>/<guideId>/<runId>.json", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "4lothru-api-"));
    tempDirectories.push(cwd);
    const server = await startApiServer({ cwd, port: 0 });
    servers.push(server);

    const run = {
      id: "run-api-1",
      guideId: "GUIDE-1",
      release: "2099.01.01",
      title: "Recorded guide",
      status: "passed",
      startedAt: "2099-01-01T00:00:00.000Z",
      steps: [],
    };

    const saved = await fetch(`${server.url}/__4lothru/evidence`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ run }),
    });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({
      path: "evidence/2099.01.01/GUIDE-1/run-api-1.json",
      release: "2099.01.01",
      guideId: "GUIDE-1",
      id: "run-api-1",
    });
    const file = path.join(cwd, "evidence", "2099.01.01", "GUIDE-1", "run-api-1.json");
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({ id: "run-api-1", status: "passed" });

    const one = await fetch(`${server.url}/__4lothru/evidence/2099.01.01/GUIDE-1/run-api-1`);
    expect(one.status).toBe(200);
    expect(await one.json()).toMatchObject({ id: "run-api-1", release: "2099.01.01", guideId: "GUIDE-1" });

    const collection = await fetch(`${server.url}/__4lothru/evidence/2099.01.01/GUIDE-1`);
    expect(collection.status).toBe(200);
    expect(await collection.json()).toMatchObject({ runs: [{ id: "run-api-1" }] });

    const removed = await fetch(`${server.url}/__4lothru/evidence/2099.01.01/GUIDE-1/run-api-1`, {
      method: "DELETE",
    });
    expect(removed.status).toBe(200);
    expect(existsSync(file)).toBe(false);
  });

  it("creates, reads, and deletes short evidence links", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "4lothru-api-"));
    tempDirectories.push(cwd);
    const server = await startApiServer({ cwd, port: 0 });
    servers.push(server);

    const runs = [
      {
        id: "run-short-1",
        guideId: "GUIDE-1",
        release: "2099.01.01",
        title: "Short link guide",
        status: "passed",
        startedAt: "2099-01-01T00:00:00.000Z",
        steps: [],
      },
    ];

    const created = await fetch(`${server.url}/__4lothru/short-links`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ runs }),
    });
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as { id: string; url: string; path: string };
    expect(createdBody.id).toMatch(/^[A-Za-z0-9_-]{6,64}$/);
    expect(createdBody.url).toBe(`/s/${createdBody.id}`);
    expect(existsSync(path.join(cwd, createdBody.path))).toBe(true);

    const loaded = await fetch(`${server.url}/__4lothru/short-links/${createdBody.id}`);
    expect(loaded.status).toBe(200);
    expect(await loaded.json()).toMatchObject({ id: createdBody.id, runs });

    const missing = await fetch(`${server.url}/__4lothru/short-links/missing-id`);
    expect(missing.status).toBe(404);

    const invalid = await fetch(`${server.url}/__4lothru/short-links`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ runs: [{ id: "invalid" }] }),
    });
    expect(invalid.status).toBe(400);

    const removed = await fetch(`${server.url}/__4lothru/short-links/${createdBody.id}`, {
      method: "DELETE",
    });
    expect(removed.status).toBe(200);
    const afterDelete = await fetch(`${server.url}/__4lothru/short-links/${createdBody.id}`);
    expect(afterDelete.status).toBe(404);
  });
});
