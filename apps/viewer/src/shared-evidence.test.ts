import { afterEach, describe, expect, it, vi } from "vitest";
import type { EvidenceRun } from "@4lothru/guide-schema";
import { resetRepoConnectionState } from "./repo";
import { configureViewerRuntime, resetViewerRuntime } from "./runtime";
import {
  decodeEvidenceShareHash,
  loadSharedEvidenceRuns,
  loadShortLinkRuns,
  screenshotFileExtension,
  shareEvidenceRun,
} from "./shared-evidence";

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

  it("creates and loads short evidence links through the local short-link server", async () => {
    configureViewerRuntime({ embedded: true });
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "http://localhost:4317/__4lothru/health") {
        return { ok: true, status: 200, json: async () => ({ ok: true, shortLinks: true }) };
      }
      if (url === "http://localhost:4317/__4lothru/evidence" && init?.method === "PUT") {
        return { ok: true, status: 200, json: async () => ({ path: "evidence/My Res/RECORDED-GUIDE/run-share-1.json" }) };
      }
      if (url === "http://localhost:4317/__4lothru/short-links" && init?.method === "POST") {
        return { ok: true, status: 201, json: async () => ({ id: "AbCd1234", url: "/s/AbCd1234" }) };
      }
      if (url === "http://localhost:4317/__4lothru/short-links/AbCd1234") {
        return { ok: true, status: 200, json: async () => ({ id: "AbCd1234", runs: [run] }) };
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const route = await shareEvidenceRun(run);
    expect(route).toBe("/s/AbCd1234");
    expect(await loadShortLinkRuns("AbCd1234")).toEqual([run]);
  });

  it("round-trips screenshots when images cannot be re-encoded and detects their extensions", async () => {
    configureViewerRuntime({ embedded: true });
    const fetchMock = vi.fn(async () => {
      throw new Error("offline");
    });
    vi.stubGlobal("fetch", fetchMock);
    const runWithScreenshots: EvidenceRun = {
      ...run,
      steps: [
        {
          stepId: "step-1",
          stepIndex: 0,
          status: "passed",
          screenshot: "data:image/jpeg;base64,abc",
        },
      ],
      completionScreenshot: "data:image/webp;base64,def",
    };

    const route = await shareEvidenceRun(runWithScreenshots);
    expect(await decodeEvidenceShareHash(route.slice(route.indexOf("#")))).toEqual([runWithScreenshots]);
    expect(screenshotFileExtension("data:image/jpeg;base64,abc")).toBe("jpg");
    expect(screenshotFileExtension("data:image/webp;base64,def")).toBe("webp");
    expect(screenshotFileExtension("data:image/png;base64,ghi")).toBe("png");
    expect(screenshotFileExtension(undefined)).toBe("jpg");
  });
});
