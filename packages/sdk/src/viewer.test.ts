import { afterEach, describe, expect, it, vi } from "vitest";
import { isViewerRoute, mountViewer, normalizeGuideBaseUrl } from "./viewer.js";

const catalog = [
  {
    id: "PAY-1245",
    title: "Create a Payment",
    application: "demo-bank",
    release: "2026.08.26",
    stepCount: 3,
    startUrl: "/payments/new",
    status: "active",
  },
  {
    id: "LEGACY-1",
    title: "Old flow",
    application: "demo-bank",
    release: "2026.06.12",
    stepCount: 1,
    startUrl: "https://app.example.com/old",
    status: "archived",
  },
];

function mockCatalogResponse(body: unknown = catalog, ok = true, status = 200) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok,
    status,
    json: async () => body,
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  document.body.innerHTML = "";
  document.body.style.overflow = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("isViewerRoute", () => {
  it("matches /4lothru with or without a trailing slash", () => {
    expect(isViewerRoute("/4lothru")).toBe(true);
    expect(isViewerRoute("/4lothru/")).toBe(true);
    expect(isViewerRoute("/payments/new")).toBe(false);
  });

  it("supports a custom path and disabling the route", () => {
    expect(isViewerRoute("/guides-ui", "/guides-ui")).toBe(true);
    expect(isViewerRoute("/app/4lothru", "/app/4lothru")).toBe(true);
    expect(isViewerRoute("/4lothru", false)).toBe(false);
  });
});

describe("normalizeGuideBaseUrl", () => {
  it("defaults blank values to /guides and removes trailing slashes", () => {
    expect(normalizeGuideBaseUrl(undefined)).toBe("/guides");
    expect(normalizeGuideBaseUrl("   ")).toBe("/guides");
    expect(normalizeGuideBaseUrl("/assets/guides/")).toBe("/assets/guides");
  });
});

describe("mountViewer", () => {
  it("fetches the environment catalog and links each guide to its start URL", async () => {
    const fetchMock = mockCatalogResponse();

    const handle = mountViewer({});
    await handle.ready;

    expect(fetchMock).toHaveBeenCalledWith("/guides/index.json", { credentials: "same-origin" });
    const links = [...document.querySelectorAll<HTMLAnchorElement>(".tg-viewer-guide")];
    expect(links).toHaveLength(2);

    const payment = links.find((link) => link.dataset.guideId === "PAY-1245")!;
    expect(payment.textContent).toContain("Create a Payment");
    expect(payment.textContent).toContain("3 steps");
    expect(new URL(payment.href).pathname).toBe("/payments/new");
    expect(new URL(payment.href).searchParams.get("trail")).toBe("PAY-1245");
    expect(new URL(payment.href).searchParams.get("release")).toBe("2026.08.26");

    const archived = links.find((link) => link.dataset.guideId === "LEGACY-1")!;
    expect(archived.textContent).toContain("archived");
    expect(archived.href).toBe("https://app.example.com/old?trail=LEGACY-1&release=2026.06.12");

    handle.destroy();
    expect(document.getElementById("trail-viewer-root")).toBeNull();
  });

  it("uses a custom guide base URL", async () => {
    const fetchMock = mockCatalogResponse([], true);

    const handle = mountViewer({ guideBaseUrl: "/assets/guides/" });
    await handle.ready;

    expect(fetchMock).toHaveBeenCalledWith("/assets/guides/index.json", { credentials: "same-origin" });
    expect(document.body.textContent).toContain("No guides are available");
    handle.destroy();
  });

  it("shows an error with a retry action when the catalog cannot be loaded", async () => {
    mockCatalogResponse({ error: "missing" }, false, 404);

    const handle = mountViewer({});
    await handle.ready;

    expect(document.body.textContent).toContain("Unable to load guides");
    expect(document.body.textContent).toContain("/guides/index.json");
    expect(document.querySelector<HTMLButtonElement>(".tg-viewer-retry")?.textContent).toBe("Retry");
    handle.destroy();
  });
});
