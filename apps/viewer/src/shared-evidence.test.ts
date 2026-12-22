import { afterEach, describe, expect, it, vi } from "vitest";
import type { EvidenceRun } from "@4lothru/guide-schema";
import { resetViewerAppConfigCache } from "./app-config";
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
  resetViewerAppConfigCache();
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

  it("uses a configured remote short-link API in deployed environments", async () => {
    configureViewerRuntime({ embedded: true });
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/4lothru.config.json") {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            application: "browz",
            baseUrl: "https://browz.co.za",
            shortLinkApiBaseUrl: "https://api.browz.co.za/",
          }),
        };
      }
      if (url === "http://localhost:4317/__4lothru/health") throw new Error("offline");
      if (url === "https://api.browz.co.za/__4lothru/short-links" && init?.method === "POST") {
        return { ok: true, status: 201, json: async () => ({ id: "Remote12", url: "/s/Remote12" }) };
      }
      if (url === "https://api.browz.co.za/__4lothru/short-links/Remote12") {
        return { ok: true, status: 200, json: async () => ({ id: "Remote12", runs: [run] }) };
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const route = await shareEvidenceRun(run);
    expect(route).toBe("/s/Remote12");
    expect(await loadShortLinkRuns("Remote12")).toEqual([run]);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.browz.co.za/__4lothru/short-links",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("steps down screenshot previews until the self-contained link fits the compact budget", async () => {
    configureViewerRuntime({ embedded: true });
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("offline");
    }));
    vi.stubGlobal("navigator", { ...window.navigator, userAgent: "test-browser" });
    vi.stubGlobal("CompressionStream", undefined);

    class FakeImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      naturalWidth = 1000;
      naturalHeight = 500;
      seed = 0;
      set src(value: string) {
        this.seed = value.charCodeAt(value.length - 1);
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal("Image", FakeImage);

    const renderedWidths: number[] = [];
    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation(((tagName: string, options?: ElementCreationOptions) => {
      const element = originalCreateElement(tagName, options);
      if (tagName !== "canvas") return element;
      const canvas = element as HTMLCanvasElement;
      let seed = 1;
      Object.defineProperty(canvas, "getContext", {
        configurable: true,
        value: () => ({
          drawImage: (image: FakeImage) => {
            seed = image.seed;
          },
        }),
      });
      Object.defineProperty(canvas, "toDataURL", {
        configurable: true,
        value: () => {
          renderedWidths.push(canvas.width);
          const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
          const length = Math.round(canvas.width * 1.8) + 20;
          let state = seed * 9973 + canvas.width;
          let data = "";
          for (let index = 0; index < length; index += 1) {
            state = (state * 1664525 + 1013904223) >>> 0;
            data += alphabet[state % alphabet.length];
          }
          return `data:image/webp;base64,${data}`;
        },
      });
      return canvas;
    }) as typeof document.createElement);

    const source = (index: number) => `data:image/jpeg;base64,${"A".repeat(20_000)}${index}`;
    const runWithScreenshots: EvidenceRun = {
      ...run,
      steps: [0, 1, 2, 3].map((index) => ({
        stepId: `step-${index + 1}`,
        stepIndex: index,
        status: "passed",
        screenshot: source(index),
      })),
      completionScreenshot: source(4),
    };

    const route = await shareEvidenceRun(runWithScreenshots);
    const hash = route.slice(route.indexOf("#"));

    expect(hash.length).toBeLessThanOrEqual(5_010);
    expect(renderedWidths).toContain(320);
    expect(renderedWidths).not.toContain(240);
    expect(await decodeEvidenceShareHash(hash)).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: run.id })]),
    );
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
