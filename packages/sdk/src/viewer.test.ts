import { afterEach, describe, expect, it, vi } from "vitest";
import { isViewerRoute, mountViewer, normalizeGuideBaseUrl } from "./viewer.js";
import { resetRepoFolderMemory, type DirectoryHandleLike } from "./viewer-files.js";
import { resetViewerLibraryMemory } from "./viewer-library.js";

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

async function flushAsync(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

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
  window.localStorage?.clear();
  resetViewerLibraryMemory();
  resetRepoFolderMemory();
  delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker;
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
  it("fetches the environment catalog and lists releases before their guides", async () => {
    const fetchMock = mockCatalogResponse();

    const handle = mountViewer({});
    await handle.ready;

    expect(fetchMock).toHaveBeenCalledWith("/guides/index.json", { credentials: "same-origin" });
    expect(document.querySelector(".tg-viewer-title")?.textContent).toBe("Releases");
    expect(document.body.textContent).toContain("Select a release to open its guides");
    expect(document.querySelectorAll(".tg-viewer-guide")).toHaveLength(0);

    const releases = [...document.querySelectorAll<HTMLButtonElement>(".tg-viewer-release-link")];
    expect(releases.map((button) => button.dataset.release)).toEqual(["2026.08.26", "2026.06.12"]);
    expect(releases[0]?.closest(".tg-viewer-release-card")?.textContent).toContain("1 guide");

    releases[0]!.click();
    const payment = document.querySelector<HTMLAnchorElement>(
      '.tg-viewer-guide[data-guide-id="PAY-1245"]',
    )!;
    expect(payment.textContent).toContain("Create a Payment");
    expect(payment.textContent).toContain("3 steps");

    handle.destroy();
    expect(document.getElementById("trail-viewer-root")).toBeNull();
  });

  it("uses a custom guide base URL", async () => {
    const fetchMock = mockCatalogResponse([], true);

    const handle = mountViewer({ guideBaseUrl: "/assets/guides/" });
    await handle.ready;

    expect(fetchMock).toHaveBeenCalledWith("/assets/guides/index.json", { credentials: "same-origin" });
    expect(document.body.textContent).toContain("No releases are available");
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

  it("shows the latest viewer actions and creates a release", async () => {
    mockCatalogResponse();

    const handle = mountViewer({});
    await handle.ready;

    expect(document.body.textContent).toContain("Create release");
    expect(document.body.textContent).toContain("Record a guide");
    expect(document.body.textContent).toContain("Import YAML");
    expect(document.body.textContent).toContain("Evidence");
    expect(document.querySelector<HTMLInputElement>('input[type="checkbox"]')).not.toBeNull();

    [...document.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent === "Create release")!
      .click();
    const releaseInput = document.querySelector<HTMLInputElement>('input[aria-label="Release name"]')!;
    releaseInput.value = "2099.06.06";
    const form = releaseInput.closest("form")!;
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    expect(document.querySelector(".tg-viewer-title")?.textContent).toBe("2099.06.06");
    expect(document.body.textContent).toContain("No guides are available in this release.");
    expect(window.localStorage?.getItem("4lothru:releases") ?? "2099.06.06").toContain("2099.06.06");
    handle.destroy();
  });

  it("removes a catalog release and keeps it hidden after reload", async () => {
    mockCatalogResponse();
    vi.spyOn(window, "confirm").mockReturnValue(true);

    const handle = mountViewer({});
    await handle.ready;

    const card = [...document.querySelectorAll<HTMLElement>(".tg-viewer-release-card")].find((item) =>
      item.textContent?.includes("2026.08.26"),
    )!;
    [...card.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent === "Delete release")!
      .click();
    await flushAsync();

    expect(document.querySelector('.tg-viewer-release-link[data-release="2026.08.26"]')).toBeNull();
    expect(document.body.textContent).toContain("Deleted release");
    handle.destroy();

    const reloaded = mountViewer({});
    await reloaded.ready;
    expect(document.querySelector('.tg-viewer-release-link[data-release="2026.08.26"]')).toBeNull();
    expect(document.querySelector('.tg-viewer-release-link[data-release="2026.06.12"]')).not.toBeNull();
    reloaded.destroy();
  });

  it("imports a YAML guide into the browser library and opens its detail page", async () => {
    mockCatalogResponse([]);

    const handle = mountViewer({});
    await handle.ready;

    [...document.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent === "Import YAML")!
      .click();
    const textarea = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Guide YAML or JSON"]')!;
    textarea.value = [
      "id: LOCAL-1",
      "title: Local guide",
      "application: my-app",
      "release: 2099.01.01",
      "start:",
      "  url: http://localhost:3000/start",
      "steps:",
      "  - id: verify",
      "    action: verify",
      "    target:",
      "      text: Ready",
      "    instruction: Verify ready.",
      "",
    ].join("\n");
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    [...document.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent === "Save to browser library")!
      .click();
    await flushAsync();

    expect(document.querySelector(".tg-viewer-title")?.textContent).toBe("Local guide");
    expect(document.body.textContent).toContain("1 test steps");
    expect(window.localStorage?.getItem("4lothru:library") ?? "LOCAL-1").toContain("LOCAL-1");
    handle.destroy();
  });

  it("renders the recording form and saves a recording message", async () => {
    mockCatalogResponse([]);
    const popup = { postMessage: vi.fn() } as unknown as Window;
    vi.spyOn(window, "open").mockReturnValue(popup);

    const handle = mountViewer({});
    await handle.ready;

    [...document.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent === "● Record a guide")!
      .click();
    expect(document.body.textContent).toContain("Record a guide in your application");

    const urlInput = document.querySelector<HTMLInputElement>('input[type="url"]')!;
    urlInput.value = "http://localhost:3000/feature";
    urlInput.dispatchEvent(new Event("input", { bubbles: true }));
    [...document.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent === "Open application & record")!
      .click();
    expect(window.open).toHaveBeenCalled();

    window.dispatchEvent(
      new MessageEvent("message", {
        origin: "http://localhost:3000",
        data: {
          type: "4lothru:recording",
          state: "stopped",
          recording: {
            id: "REC-1",
            title: "Recorded flow",
            application: "my-app",
            release: "2099.03.03",
            start: { url: "http://localhost:3000/feature" },
            steps: [
              {
                id: "click-go",
                action: "click",
                target: { text: "Go" },
                instruction: "Click Go.",
              },
            ],
          },
        },
      }),
    );

    expect(window.localStorage?.getItem("4lothru:library") ?? "REC-1").toContain("REC-1");
    expect(document.body.textContent).toContain('Saved "Recorded flow" to your browser library.');
    handle.destroy();
  });

  it("writes a saved guide to guides/releases when a repo folder is connected", async () => {
    mockCatalogResponse([]);
    const files = new Map<string, string>();
    const makeDirectory = (name: string, prefix: string): DirectoryHandleLike => ({
      name,
      async getDirectoryHandle(child: string, options?: { create?: boolean }) {
        if (!options?.create && !files.has(`${prefix}/${child}`)) throw new Error("missing");
        return makeDirectory(child, `${prefix}/${child}`);
      },
      async getFileHandle(file: string) {
        return {
          async createWritable() {
            return {
              async write(data: string) {
                files.set(`${prefix}/${file}`, data);
              },
              async close() {},
            };
          },
        };
      },
      async removeEntry() {},
    });
    const projectRoot: DirectoryHandleLike = {
      name: "browz",
      async getDirectoryHandle(child: string, options?: { create?: boolean }) {
        if (child === "guides" && options?.create) {
          return {
            name: "guides",
            async getDirectoryHandle(name: string, opts?: { create?: boolean }) {
              if (name === "releases" && opts?.create) return makeDirectory("releases", "releases");
              throw new Error("missing");
            },
            async getFileHandle() {
              throw new Error("not a file");
            },
          };
        }
        throw new Error(`missing ${child}`);
      },
      async getFileHandle() {
        throw new Error("not a file");
      },
      async removeEntry() {},
    };
    const showDirectoryPicker = vi.fn().mockResolvedValue(projectRoot);
    (window as unknown as { showDirectoryPicker?: typeof showDirectoryPicker }).showDirectoryPicker =
      showDirectoryPicker;

    const handle = mountViewer({});
    await handle.ready;

    [...document.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent === "Connect repo folder")!
      .click();
    await flushAsync();
    expect(showDirectoryPicker).toHaveBeenCalled();

    [...document.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent === "Import YAML")!
      .click();
    const textarea = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Guide YAML or JSON"]')!;
    textarea.value = [
      "id: REPO-1",
      "title: Repo guide",
      "application: browz",
      "release: 2099.04.04",
      "start:",
      "  url: http://localhost:4200/farm",
      "steps:",
      "  - id: verify",
      "    action: verify",
      "    target:",
      "      text: Ready",
      "    instruction: Verify ready.",
      "",
    ].join("\n");
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    [...document.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent === "Save to browser library")!
      .click();
    await flushAsync();

    expect(files.get("releases/2099.04.04/REPO-1.yaml")).toContain("id: REPO-1");
    expect(document.body.textContent).toContain("guides/releases/2099.04.04/REPO-1.yaml");
    handle.destroy();
  });
});
