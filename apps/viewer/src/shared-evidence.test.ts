import { afterEach, describe, expect, it, vi } from "vitest";
import type { EvidenceRun } from "@4lothru/guide-schema";
import { resetRepoConnectionState } from "./repo";
import { configureViewerRuntime, resetViewerRuntime } from "./runtime";
import { decodeEvidenceShareHash, loadSharedEvidenceRuns, shareEvidenceRun } from "./shared-evidence";

const run: EvidenceRun = {
  id: "run-share-1",
  guideId: "RECORDED-GUIDE",
  release: "My Res",
  status: "passed",
  startedAt: "2026-12-22T09:00:00.000Z",
  steps: [],
};

afterEach(() => {
  resetRepoConnectionState();
  resetViewerRuntime();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("shared evidence with local 4lothru API", () => {
  it("writes and reads shared evidence through the local API in the embedded viewer", async () => {
    configureViewerRuntime({ embedded: true });
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "http://localhost:4317/__4lothru/health") {
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      if (url === "http://localhost:4317/__4lothru/evidence" && init?.method === "PUT") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ path: "evidence/My Res/RECORDED-GUIDE/run-share-1.json" }),
        };
      }
      if (url === "http://localhost:4317/__4lothru/evidence/My%20Res/RECORDED-GUIDE/run-share-1") {
        return { ok: true, status: 200, json: async () => run };
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const route = await shareEvidenceRun(run);
    expect(route.startsWith("/shared-evidence/My%20Res/RECORDED-GUIDE/run-share-1#evidence=")).toBe(true);
    expect(await decodeEvidenceShareHash(route.slice(route.indexOf("#")))).toEqual([run]);
    const loaded = await loadSharedEvidenceRuns({
      release: "My Res",
      guideId: "RECORDED-GUIDE",
      runId: "run-share-1",
    });
    expect(loaded).toEqual([run]);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:4317/__4lothru/evidence",
      expect.objectContaining({ method: "PUT" }),
    );
  });

  it("creates a self-contained share link when no local API is reachable", async () => {
    configureViewerRuntime({ embedded: true });
    const fetchMock = vi.fn(async () => {
      throw new Error("offline");
    });
    vi.stubGlobal("fetch", fetchMock);

    const route = await shareEvidenceRun(run);
    expect(route.startsWith("/shared-evidence/My%20Res/RECORDED-GUIDE/run-share-1#evidence=")).toBe(true);
    const hash = route.slice(route.indexOf("#"));
    expect(await decodeEvidenceShareHash(hash)).toEqual([run]);
    expect(await decodeEvidenceShareHash("")).toBeNull();
  });
});
