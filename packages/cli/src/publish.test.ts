import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { publishGuides } from "./publish.js";

const RELEASE = "2099.01.01";
const tempDirectories: string[] = [];

function createFixture(): string {
  const root = mkdtempSync(path.join(tmpdir(), "trail-publish-"));
  tempDirectories.push(root);
  const releaseRoot = path.join(root, "guides", "releases", RELEASE);
  mkdirSync(releaseRoot, { recursive: true });
  writeFileSync(
    path.join(releaseRoot, "PAY-1.yaml"),
    [
      "id: PAY-1",
      "title: Pay",
      "application: demo-bank",
      `release: ${RELEASE}`,
      "start:",
      "  url: http://localhost:3001/payments/new",
      "steps:",
      "  - id: verify",
      "    action: verify",
      "    target: { text: Ready }",
      "    instruction: Verify readiness.",
    ].join("\n"),
  );
  writeFileSync(
    path.join(releaseRoot, "PAY-2.yaml"),
    [
      "id: PAY-2",
      "title: Pay 2",
      "application: demo-bank",
      `release: ${RELEASE}`,
      "start:",
      "  url: http://localhost:3001/payments/new",
      "steps:",
      "  - id: verify",
      "    action: verify",
      "    target: { text: Ready }",
      "    instruction: Verify readiness.",
    ].join("\n"),
  );
  return path.join(root, "guides", "releases");
}

afterEach(() => {
  for (const directory of tempDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
  vi.unstubAllGlobals();
});

describe("publishGuides", () => {
  it("uploads resolved guides with the workspace API key", async () => {
    const guidesRoot = createFixture();
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        requests.push({ url, init });
        return { ok: true, status: 200, json: async () => ({ status: "created" }) } as Response;
      }),
    );

    const results = await publishGuides({
      apiUrl: "https://cloud.example.com",
      apiKey: "4l_test",
      guidesRoot,
    });

    expect(results.map((result) => result.status)).toEqual(["published", "published"]);
    expect(requests).toHaveLength(2);
    expect(requests[0]!.url).toBe(`https://cloud.example.com/api/guides/${RELEASE}/PAY-1`);
    expect(requests[0]!.init?.method).toBe("PUT");
    expect((requests[0]!.init?.headers as Record<string, string>)["x-4lothru-key"]).toBe("4l_test");
    expect(JSON.parse(String(requests[0]!.init?.body)).id).toBe("PAY-1");
  });

  it("supports filtering by guide id", async () => {
    const guidesRoot = createFixture();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }) as Response));

    const results = await publishGuides({
      apiUrl: "https://cloud.example.com",
      apiKey: "4l_test",
      guidesRoot,
      guide: "PAY-2",
    });

    expect(results).toEqual([{ release: RELEASE, id: "PAY-2", status: "published" }]);
  });

  it("does not send requests during a dry run", async () => {
    const guidesRoot = createFixture();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const results = await publishGuides({
      apiUrl: "https://cloud.example.com",
      apiKey: "4l_test",
      guidesRoot,
      dryRun: true,
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(results.every((result) => result.status === "skipped")).toBe(true);
  });

  it("requires a cloud API URL", async () => {
    const guidesRoot = createFixture();
    await expect(publishGuides({ apiKey: "4l_test", guidesRoot })).rejects.toThrow(/api-url/i);
  });

  it("reads cloud defaults from 4lothru.config.json", async () => {
    const guidesRoot = createFixture();
    const cwd = path.resolve(guidesRoot, "../../..");
    writeFileSync(
      path.join(cwd, "4lothru.config.json"),
      JSON.stringify({
        cloud: {
          apiUrl: "https://cloud.example.com/",
          application: "demo-bank",
          release: RELEASE,
        },
      }),
    );
    const requests: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        requests.push(url);
        return { ok: true, status: 200, json: async () => ({}) } as Response;
      }),
    );

    const results = await publishGuides({ apiKey: "4l_test", cwd, guidesRoot });

    expect(results.map((result) => result.status)).toEqual(["published", "published"]);
    expect(requests[0]).toBe(`https://cloud.example.com/api/guides/${RELEASE}/PAY-1`);
  });
});
