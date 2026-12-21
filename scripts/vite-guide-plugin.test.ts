import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { guideDevServerPlugin, sharedEvidencePlugin } from "./vite-guide-plugin";

const RELEASE = "2099.01.01";

function authorGuideYaml(id: string): string {
  return [
    `id: ${id}`,
    `title: ${id} title`,
    "application: demo-app",
    `release: ${RELEASE}`,
    "",
    "start:",
    "  url: http://localhost:3001/",
    "",
    "steps:",
    "  - id: go",
    "    target:",
    "      text: Go",
    "    action: click",
    "    instruction: Click go.",
    "",
  ].join("\n");
}

interface CapturedResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string | undefined;
}

/** Invokes the plugin's middleware with a fake req/res and captures the response. */
function createHarness(guidesRoot: string): (url: string) => Promise<CapturedResponse> {
  let middleware:
    | ((req: unknown, res: unknown, next: () => void) => Promise<void>)
    | undefined;
  const plugin = guideDevServerPlugin(guidesRoot);
  const configure = plugin.configureServer;
  if (typeof configure !== "function") throw new Error("configureServer hook missing");
  configure.call({} as never, {
    middlewares: { use: (fn: typeof middleware) => (middleware = fn) },
  } as never);

  return async (url: string) => {
    const captured: CapturedResponse = { statusCode: 200, headers: {}, body: undefined };
    let nextCalled = false;
    await middleware!(
      { url, headers: {} },
      {
        setHeader(name: string, value: string) {
          captured.headers[name] = value;
        },
        end(body: string) {
          captured.body = body;
        },
        get statusCode() {
          return captured.statusCode;
        },
        set statusCode(value: number) {
          captured.statusCode = value;
        },
      },
      () => {
        nextCalled = true;
      },
    );
    if (nextCalled) throw new Error(`Request was not handled by the middleware: ${url}`);
    return captured;
  };
}

function setupGuides(): string {
  const guidesRoot = mkdtempSync(path.join(tmpdir(), "trail-guides-"));
  const releaseDir = path.join(guidesRoot, RELEASE);
  mkdirSync(releaseDir, { recursive: true });
  writeFileSync(path.join(releaseDir, "YML-GUIDE.yml"), authorGuideYaml("YML-GUIDE"));
  writeFileSync(path.join(releaseDir, "YAML-GUIDE.yaml"), authorGuideYaml("YAML-GUIDE"));
  writeFileSync(path.join(releaseDir, "renamed-source.yaml"), authorGuideYaml("RENAMED-GUIDE"));
  return guidesRoot;
}

describe("guideDevServerPlugin", () => {
  it("serves a catalog of resolved guides", async () => {
    const request = createHarness(setupGuides());
    const response = await request(`/guides/index.json`);
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body!)).toEqual([
      {
        id: "RENAMED-GUIDE",
        title: "RENAMED-GUIDE title",
        application: "demo-app",
        release: RELEASE,
        stepCount: 1,
        startUrl: "http://localhost:3001/",
        status: "active",
      },
      {
        id: "YAML-GUIDE",
        title: "YAML-GUIDE title",
        application: "demo-app",
        release: RELEASE,
        stepCount: 1,
        startUrl: "http://localhost:3001/",
        status: "active",
      },
      {
        id: "YML-GUIDE",
        title: "YML-GUIDE title",
        application: "demo-app",
        release: RELEASE,
        stepCount: 1,
        startUrl: "http://localhost:3001/",
        status: "active",
      },
    ]);
  });

  it("serves a .yml guide as JSON, same as .yaml", async () => {
    const request = createHarness(setupGuides());

    const ymlResponse = await request(`/guides/releases/${RELEASE}/YML-GUIDE.json`);
    expect(ymlResponse.statusCode).toBe(200);
    expect(ymlResponse.headers["Content-Type"]).toBe("application/json");
    const ymlGuide = JSON.parse(ymlResponse.body!);
    expect(ymlGuide.id).toBe("YML-GUIDE");
    expect(ymlGuide.steps).toHaveLength(1);

    const yamlResponse = await request(`/guides/releases/${RELEASE}/YAML-GUIDE.json`);
    expect(yamlResponse.statusCode).toBe(200);
    const yamlGuide = JSON.parse(yamlResponse.body!);
    expect(yamlGuide.id).toBe("YAML-GUIDE");
    expect(yamlGuide.steps).toEqual(ymlGuide.steps);
  });

  it("returns 404 for a guide that exists in neither extension", async () => {
    const request = createHarness(setupGuides());
    const response = await request(`/guides/releases/${RELEASE}/NOPE.json`);
    expect(response.statusCode).toBe(404);
    expect(JSON.parse(response.body!)).toEqual({ error: "Guide not found" });
  });

  it("resolves a guide by YAML id when its source filename differs", async () => {
    const request = createHarness(setupGuides());
    const response = await request(`/guides/releases/${RELEASE}/RENAMED-GUIDE.json`);
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body!).id).toBe("RENAMED-GUIDE");
  });
});

function createSharedHarness(sharedRoot: string) {
  let middleware:
    | ((req: unknown, res: unknown, next: () => void) => Promise<void>)
    | undefined;
  const plugin = sharedEvidencePlugin(sharedRoot);
  const configure = plugin.configureServer;
  if (typeof configure !== "function") throw new Error("configureServer hook missing");
  configure.call({} as never, {
    middlewares: { use: (fn: typeof middleware) => (middleware = fn) },
  } as never);

  return async (options: { url: string; method?: string; body?: unknown }): Promise<CapturedResponse> => {
    const captured: CapturedResponse = { statusCode: 200, headers: {}, body: undefined };
    let nextCalled = false;
    const request = Readable.from(
      options.body === undefined ? [] : [typeof options.body === "string" ? options.body : JSON.stringify(options.body)],
    );
    Object.assign(request, {
      url: options.url,
      method: options.method ?? "GET",
      headers: { "content-type": "application/json" },
    });
    await middleware!(
      request,
      {
        setHeader(name: string, value: string) {
          captured.headers[name] = value;
        },
        end(body: string) {
          captured.body = body;
        },
        get statusCode() {
          return captured.statusCode;
        },
        set statusCode(value: number) {
          captured.statusCode = value;
        },
      },
      () => {
        nextCalled = true;
      },
    );
    if (nextCalled) throw new Error(`Request was not handled by the middleware: ${options.url}`);
    return captured;
  };
}

function sharedRun(overrides: Record<string, unknown> = {}) {
  return {
    id: "run-123",
    guideId: "PAY-1245",
    release: RELEASE,
    title: "Create a Payment",
    status: "passed",
    startedAt: "2026-12-20T10:00:00.000Z",
    completedAt: "2026-12-20T10:01:00.000Z",
    steps: [
      {
        stepId: "amount",
        stepIndex: 0,
        status: "passed",
        screenshot: "data:image/jpeg;base64,abc",
      },
    ],
    ...overrides,
  };
}

describe("sharedEvidencePlugin", () => {
  it("writes a shared run to disk and serves it back", async () => {
    const sharedRoot = mkdtempSync(path.join(tmpdir(), "trail-shared-"));
    const request = createSharedHarness(sharedRoot);
    const run = sharedRun();

    const shareResponse = await request({
      url: "/__4lothru/shared-evidence",
      method: "POST",
      body: { runs: [run] },
    });
    expect(shareResponse.statusCode).toBe(200);
    const shared = JSON.parse(shareResponse.body!);
    expect(shared.runs).toEqual([
      {
        id: "run-123",
        release: RELEASE,
        guideId: "PAY-1245",
        file: `${RELEASE}/PAY-1245/run-123.json`,
        url: `/shared-evidence/${RELEASE}/PAY-1245/run-123`,
      },
    ]);

    const storedFile = path.join(sharedRoot, RELEASE, "PAY-1245", "run-123.json");
    expect(existsSync(storedFile)).toBe(true);
    expect(JSON.parse(readFileSync(storedFile, "utf8"))).toEqual(run);

    const fetchResponse = await request({
      url: `/shared-evidence/${RELEASE}/PAY-1245/run-123.json`,
    });
    expect(fetchResponse.statusCode).toBe(200);
    expect(fetchResponse.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(fetchResponse.body!)).toEqual(run);
  });

  it("returns 404 for evidence that has not been shared", async () => {
    const sharedRoot = mkdtempSync(path.join(tmpdir(), "trail-shared-"));
    const request = createSharedHarness(sharedRoot);

    const response = await request({
      url: `/shared-evidence/${RELEASE}/PAY-1245/missing.json`,
    });
    expect(response.statusCode).toBe(404);
  });

  it("lists all shared runs for a guide and globally, newest first", async () => {
    const sharedRoot = mkdtempSync(path.join(tmpdir(), "trail-shared-"));
    const request = createSharedHarness(sharedRoot);
    const older = sharedRun({ id: "run-older", startedAt: "2026-12-20T09:00:00.000Z" });
    const newer = sharedRun({ id: "run-newer", startedAt: "2026-12-20T11:00:00.000Z" });
    const otherGuide = sharedRun({
      id: "run-other",
      guideId: "PAY-1261",
      startedAt: "2026-12-20T10:00:00.000Z",
    });

    const shareResponse = await request({
      url: "/__4lothru/shared-evidence",
      method: "POST",
      body: { runs: [older, newer, otherGuide] },
    });
    expect(shareResponse.statusCode).toBe(200);

    const guideResponse = await request({
      url: `/shared-evidence/${RELEASE}/PAY-1245/index.json`,
    });
    expect(guideResponse.statusCode).toBe(200);
    expect(JSON.parse(guideResponse.body!).runs.map((run: { id: string }) => run.id)).toEqual([
      "run-newer",
      "run-older",
    ]);

    const allResponse = await request({ url: "/shared-evidence/index.json" });
    expect(allResponse.statusCode).toBe(200);
    expect(JSON.parse(allResponse.body!).runs.map((run: { id: string }) => run.id)).toEqual([
      "run-newer",
      "run-other",
      "run-older",
    ]);
  });

  it("returns an empty list when no runs have been shared yet", async () => {
    const sharedRoot = mkdtempSync(path.join(tmpdir(), "trail-shared-"));
    const request = createSharedHarness(sharedRoot);

    const guideResponse = await request({
      url: `/shared-evidence/${RELEASE}/PAY-1245/index.json`,
    });
    expect(guideResponse.statusCode).toBe(200);
    expect(JSON.parse(guideResponse.body!)).toEqual({ runs: [] });

    const allResponse = await request({ url: "/shared-evidence/index.json" });
    expect(allResponse.statusCode).toBe(200);
    expect(JSON.parse(allResponse.body!)).toEqual({ runs: [] });
  });

  it("updates a shared run's name and deletes the run file", async () => {
    const sharedRoot = mkdtempSync(path.join(tmpdir(), "trail-shared-"));
    const request = createSharedHarness(sharedRoot);
    const run = sharedRun();
    await request({
      url: "/__4lothru/shared-evidence",
      method: "POST",
      body: { runs: [run] },
    });

    const renameResponse = await request({
      url: `/shared-evidence/${RELEASE}/PAY-1245/run-123.json`,
      method: "PUT",
      body: sharedRun({ title: "Renamed payment run" }),
    });
    expect(renameResponse.statusCode).toBe(200);
    expect(JSON.parse(readFileSync(path.join(sharedRoot, RELEASE, "PAY-1245", "run-123.json"), "utf8")).title).toBe(
      "Renamed payment run",
    );

    const mismatchResponse = await request({
      url: `/shared-evidence/${RELEASE}/PAY-1245/run-123.json`,
      method: "PUT",
      body: sharedRun({ id: "other-run", title: "Wrong path" }),
    });
    expect(mismatchResponse.statusCode).toBe(400);

    const missingResponse = await request({
      url: `/shared-evidence/${RELEASE}/PAY-1245/missing.json`,
      method: "PUT",
      body: sharedRun({ id: "missing" }),
    });
    expect(missingResponse.statusCode).toBe(404);

    const deleteResponse = await request({
      url: `/shared-evidence/${RELEASE}/PAY-1245/run-123.json`,
      method: "DELETE",
    });
    expect(deleteResponse.statusCode).toBe(200);
    expect(JSON.parse(deleteResponse.body!)).toEqual({ deleted: true });
    expect(existsSync(path.join(sharedRoot, RELEASE, "PAY-1245", "run-123.json"))).toBe(false);

    const secondDelete = await request({
      url: `/shared-evidence/${RELEASE}/PAY-1245/run-123.json`,
      method: "DELETE",
    });
    expect(secondDelete.statusCode).toBe(200);
    expect(JSON.parse(secondDelete.body!)).toEqual({ deleted: false });

    const getDeleted = await request({
      url: `/shared-evidence/${RELEASE}/PAY-1245/run-123.json`,
    });
    expect(getDeleted.statusCode).toBe(404);
  });

  it("rejects invalid runs and path traversal segments", async () => {
    const sharedRoot = mkdtempSync(path.join(tmpdir(), "trail-shared-"));
    const request = createSharedHarness(sharedRoot);

    const traversalRun = await request({
      url: "/__4lothru/shared-evidence",
      method: "POST",
      body: { runs: [sharedRun({ release: "../../escape" })] },
    });
    expect(traversalRun.statusCode).toBe(400);
    expect(existsSync(path.join(path.dirname(sharedRoot), "escape"))).toBe(false);

    const invalidRun = await request({
      url: "/__4lothru/shared-evidence",
      method: "POST",
      body: { runs: [{ id: "missing-fields" }] },
    });
    expect(invalidRun.statusCode).toBe(400);

    const traversalGet = await request({
      url: "/shared-evidence/..%2Fescape/PAY-1245/run-123.json",
    });
    expect(traversalGet.statusCode).toBe(404);
  });
});
