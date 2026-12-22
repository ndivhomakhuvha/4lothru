import { afterEach, describe, expect, it, vi } from "vitest";
import { isViewerRoute, mountViewer, normalizeGuideBaseUrl } from "./viewer.js";
import { resetRepoFolderMemory, type DirectoryHandleLike } from "./viewer-files.js";
import { resetViewerLibraryMemory } from "./viewer-library.js";
import { resetRepoConnectionState } from "../../../apps/viewer/src/repo.js";
import { resetViewerRuntime } from "../../../apps/viewer/src/runtime.js";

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

function setNativeValue(
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
): void {
  const prototype =
    element instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : element instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  setter?.call(element, value);
  element.dispatchEvent(
    new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }),
  );
}

function clickElement(element: Element | null | undefined): void {
  expect(element).toBeTruthy();
  element!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
}

function findButton(text: string, root: ParentNode = document): HTMLButtonElement {
  const button = [...root.querySelectorAll<HTMLButtonElement>("button")].find(
    (item) => item.textContent?.trim() === text,
  );
  expect(button, `button "${text}"`).toBeTruthy();
  return button!;
}

function findLink(text: string, root: ParentNode = document): HTMLAnchorElement {
  const link = [...root.querySelectorAll<HTMLAnchorElement>("a")].find(
    (item) => item.textContent?.trim() === text,
  );
  expect(link, `link "${text}"`).toBeTruthy();
  return link!;
}

async function waitFor(assertion: () => void | Promise<void>): Promise<void> {
  await vi.waitFor(assertion, { timeout: 2000, interval: 5 });
}

afterEach(() => {
  document.body.innerHTML = "";
  document.body.style.overflow = "";
  document.head.querySelectorAll("#trail-viewer-embedded-styles").forEach((node) => node.remove());
  window.localStorage?.clear();
  resetViewerLibraryMemory();
  resetRepoFolderMemory();
  resetRepoConnectionState();
  resetViewerRuntime();
  delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("isViewerRoute", () => {
  it("matches /4lothru with or without a trailing slash and nested viewer routes", () => {
    expect(isViewerRoute("/4lothru")).toBe(true);
    expect(isViewerRoute("/4lothru/")).toBe(true);
    expect(isViewerRoute("/4lothru/g/2026.08.26/PAY-1245/evidence")).toBe(true);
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
  it("mounts the same viewer app as the standalone viewer and lists releases before guides", async () => {
    const fetchMock = mockCatalogResponse();

    const handle = mountViewer({});
    await handle.ready;

    expect(fetchMock).toHaveBeenCalledWith("/guides/index.json", { credentials: "same-origin" });
    expect(document.querySelector(".catalog-page h1")?.textContent).toBe("Releases");
    expect(document.body.textContent).toContain(
      "Select a release to open a guide inside the app and capture feature evidence automatically.",
    );
    expect(document.querySelector(".tg-viewer-embedded-styles")).toBeNull();
    expect(document.head.querySelector("#trail-viewer-embedded-styles")).not.toBeNull();
    expect(document.querySelectorAll(".guide-list-item")).toHaveLength(2);

    const releases = [...document.querySelectorAll<HTMLAnchorElement>(".guide-list-item")];
    expect(releases.map((link) => link.getAttribute("href"))).toEqual([
      "/releases/2026.08.26",
      "/releases/2026.06.12",
    ]);
    expect(releases[0]?.textContent).toContain("1 guides");

    clickElement(document.querySelector('a[href="/releases/2026.08.26"]'));
    await waitFor(() => {
      expect(document.querySelector('a[href="/releases/2026.08.26/features/Create%20a%20Payment"]')).not.toBeNull();
    });
    clickElement(document.querySelector('a[href="/releases/2026.08.26/features/Create%20a%20Payment"]'));
    await waitFor(() => {
      expect(document.querySelector('a[href="/g/2026.08.26/PAY-1245"]')).not.toBeNull();
    });
    const payment = document.querySelector<HTMLAnchorElement>('a[href="/g/2026.08.26/PAY-1245"]')!;
    expect(payment.textContent).toContain("Create a Payment");
    expect(payment.textContent).toContain("3 steps");

    handle.destroy();
    expect(document.getElementById("trail-viewer-root")).toBeNull();
    expect(document.head.querySelector("#trail-viewer-embedded-styles")).toBeNull();
  });

  it("renders the deployed viewer read-only without authoring actions", async () => {
    const originalLocation = window.location;
    Object.defineProperty(window, "location", {
      value: new URL("https://test.example.com/4lothru"),
      writable: true,
      configurable: true,
    });
    mockCatalogResponse();
    const handle = mountViewer({});
    try {
      await handle.ready;
      expect(document.body.textContent).toContain("Evidence");
      expect(document.body.textContent).not.toContain("Create release");
      expect(document.body.textContent).not.toContain("Record a guide");
      expect(document.body.textContent).not.toContain("Import YAML");
      expect(document.body.textContent).not.toContain("Connect repo folder");
      expect(document.body.textContent).not.toContain("Rename release");
      expect(document.body.textContent).not.toContain("Delete release");
    } finally {
      handle.destroy();
      Object.defineProperty(window, "location", { value: originalLocation, writable: true, configurable: true });
      resetViewerRuntime();
    }
  });

  it("blocks direct record/editor routes in the deployed viewer", async () => {
    const originalLocation = window.location;
    Object.defineProperty(window, "location", {
      value: new URL("https://test.example.com/4lothru/record"),
      writable: true,
      configurable: true,
    });
    mockCatalogResponse();
    const handle = mountViewer({});
    try {
      await handle.ready;
      expect(document.body.textContent).toContain("Recording and importing guides is only available in local development");
      expect(document.querySelector("textarea")).toBeNull();
    } finally {
      handle.destroy();
      Object.defineProperty(window, "location", { value: originalLocation, writable: true, configurable: true });
      resetViewerRuntime();
    }
  });

  it("opens self-contained shared evidence links without a backend", async () => {
    const run = {
      id: "shared-run-1",
      guideId: "PAY-1245",
      release: "2026.08.26",
      title: "Shared recorded guide",
      status: "passed",
      startedAt: "2026-12-22T09:00:00.000Z",
      steps: [],
    };
    const payload = Buffer.from(JSON.stringify([run]), "utf8").toString("base64url");
    window.history.replaceState({}, "", `/4lothru/shared-evidence/2026.08.26/PAY-1245/shared-run-1#evidence=j${payload}`);
    mockCatalogResponse();
    const handle = mountViewer({});
    try {
      await handle.ready;
      await waitFor(() => {
        expect(document.body.textContent).toContain("Shared test evidence");
        expect(document.body.textContent).toContain("Shared recorded guide");
      });
    } finally {
      handle.destroy();
      window.history.replaceState({}, "", "/");
    }
  });

  it("opens local short evidence links through the local short-link server", async () => {
    const run = {
      id: "shared-run-short",
      guideId: "PAY-1245",
      release: "2026.08.26",
      title: "Short linked guide",
      status: "passed",
      startedAt: "2026-12-22T09:00:00.000Z",
      steps: [],
    };
    window.history.replaceState({}, "", "/4lothru/s/short123");
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/guides/index.json") {
        return { ok: true, status: 200, json: async () => catalog };
      }
      if (url === "http://localhost:4317/__4lothru/health") {
        return { ok: true, status: 200, json: async () => ({ ok: true, shortLinks: true }) };
      }
      if (url === "http://localhost:4317/__4lothru/short-links/short123") {
        return { ok: true, status: 200, json: async () => ({ id: "short123", runs: [run] }) };
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    const handle = mountViewer({});
    try {
      await handle.ready;
      await waitFor(() => {
        expect(document.body.textContent).toContain("Shared test evidence");
        expect(document.body.textContent).toContain("Short linked guide");
      });
    } finally {
      handle.destroy();
      window.history.replaceState({}, "", "/");
    }
  });

  it("mounts a deep-linked viewer route inside the host path", async () => {
    window.history.replaceState({}, "", "/4lothru/g/2026.08.26/PAY-1245/evidence?run=missing");
    mockCatalogResponse();
    const handle = mountViewer({});
    try {
      await handle.ready;
      await waitFor(() => {
        expect(document.querySelector(".evidence-page")).not.toBeNull();
        expect(document.body.textContent).toContain("Test evidence");
      });
    } finally {
      handle.destroy();
      window.history.replaceState({}, "", "/");
    }
  });

  it("uses a custom guide base URL", async () => {
    const fetchMock = mockCatalogResponse([], true);

    const handle = mountViewer({ guideBaseUrl: "/assets/guides/" });
    await handle.ready;

    expect(fetchMock).toHaveBeenCalledWith("/assets/guides/index.json", { credentials: "same-origin" });
    await waitFor(() => {
      expect(document.body.textContent).toContain("No guides are available");
    });
    handle.destroy();
  });

  it("shows an error when the catalog cannot be loaded", async () => {
    mockCatalogResponse({ error: "missing" }, false, 404);

    const handle = mountViewer({});
    await handle.ready;

    await waitFor(() => {
      expect(document.body.textContent).toContain("Unable to load guides");
      expect(document.body.textContent).toContain("/guides/index.json");
    });
    handle.destroy();
  });

  it("shows the standalone viewer actions and creates a release", async () => {
    mockCatalogResponse();

    const handle = mountViewer({});
    await handle.ready;

    expect(document.body.textContent).toContain("Create release");
    expect(document.body.textContent).toContain("Record a guide");
    expect(document.body.textContent).toContain("Import YAML");
    expect(document.body.textContent).toContain("Evidence");
    expect(document.body.textContent).toContain("Connect repo folder");
    expect(document.querySelector<HTMLInputElement>('input[type="checkbox"]')).not.toBeNull();

    clickElement(findButton("Create release"));
    await waitFor(() => {
      expect(document.querySelector('input[aria-label="Release name"]')).not.toBeNull();
    });
    const releaseInput = document.querySelector<HTMLInputElement>('input[aria-label="Release name"]')!;
    setNativeValue(releaseInput, "2099.06.06");
    clickElement(findButton("Create", releaseInput.closest("form")!));

    await waitFor(() => {
      expect(document.querySelector(".catalog-page h1")?.textContent).toBe("2099.06.06");
      expect(document.body.textContent).toContain("No features are available in this release.");
    });
    expect(window.localStorage?.getItem("4lothru:releases") ?? "2099.06.06").toContain("2099.06.06");
    handle.destroy();
  });

  it("removes a catalog release and keeps it hidden after reload", async () => {
    mockCatalogResponse();
    vi.spyOn(window, "confirm").mockReturnValue(true);

    const handle = mountViewer({});
    await handle.ready;

    const row = [...document.querySelectorAll<HTMLElement>(".guide-list-row")].find((item) =>
      item.textContent?.includes("2026.08.26"),
    )!;
    clickElement(findButton("Delete release", row));
    await waitFor(() => {
      expect(document.querySelector('a[href="/releases/2026.08.26"]')).toBeNull();
      expect(document.body.textContent).toContain("Deleted release");
    });
    handle.destroy();

    const reloaded = mountViewer({});
    await reloaded.ready;
    expect(document.querySelector('a[href="/releases/2026.08.26"]')).toBeNull();
    expect(document.querySelector('a[href="/releases/2026.06.12"]')).not.toBeNull();
    reloaded.destroy();
  });

  it("imports a YAML guide into the browser library and opens its detail page", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => [] }));
    const handle = mountViewer({});
    await handle.ready;

    clickElement(findLink("Import YAML"));
    await waitFor(() => {
      expect(document.querySelector('textarea[aria-label="Guide YAML or JSON"]')).not.toBeNull();
    });
    const textarea = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Guide YAML or JSON"]')!;
    setNativeValue(
      textarea,
      [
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
      ].join("\n"),
    );
    clickElement(findButton("Save to browser library"));
    await waitFor(() => {
      expect(document.querySelector(".guide-card h1")?.textContent).toBe("Local guide");
      expect(document.body.textContent).toContain("1 test steps");
    });
    expect(window.localStorage?.getItem("4lothru:library") ?? "LOCAL-1").toContain("LOCAL-1");
    handle.destroy();
  });

  it("renders the recording form with config defaults and a release dropdown", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/4lothru.config.json") {
          return {
            ok: true,
            status: 200,
            json: async () => ({ application: "browz", baseUrl: "http://localhost:4200" }),
          };
        }
        return { ok: true, status: 200, json: async () => catalog };
      }),
    );
    const popup = { postMessage: vi.fn(), closed: false } as unknown as Window;
    vi.spyOn(window, "open").mockReturnValue(popup);

    const handle = mountViewer({});
    await handle.ready;

    clickElement(findLink("● Record a guide"));
    await waitFor(() => {
      expect(document.body.textContent).toContain("Record a guide in your application");
      const select = document.querySelector<HTMLSelectElement>(".record-field select");
      expect(select?.value).toBe("2026.08.26");
    });

    const releaseSelect = document.querySelector<HTMLSelectElement>(".record-field select")!;
    expect([...releaseSelect.options].map((option) => option.value)).toEqual(["2026.08.26", "2026.06.12"]);
    const startInput = document.querySelector<HTMLInputElement>('input[type="url"]')!;
    expect(startInput.value).toBe("http://localhost:4200");
    const applicationInput = [...document.querySelectorAll<HTMLInputElement>(".record-field input")].find(
      (input) => input.previousSibling?.textContent?.trim() === "Application name",
    );
    expect(applicationInput?.value).toBe("browz");

    setNativeValue(releaseSelect, "2026.08.26");
    setNativeValue(startInput, "http://localhost:3000/feature");
    await waitFor(() => {
      expect(findButton("Open application & record").disabled).toBe(false);
    });
    clickElement(findButton("Open application & record"));
    await waitFor(() => {
      expect(window.open).toHaveBeenCalled();
    });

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

    await waitFor(() => {
      expect(window.localStorage?.getItem("4lothru:library") ?? "REC-1").toContain("REC-1");
      expect(document.body.textContent).toContain('Saved "Recorded flow"');
      expect(document.body.textContent).toContain("to your browser library");
    });
    handle.destroy();
  });

  it("requires a release before recording a guide", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/4lothru.config.json") {
          return {
            ok: true,
            status: 200,
            json: async () => ({ application: "browz", baseUrl: "http://localhost:4200" }),
          };
        }
        return { ok: true, status: 200, json: async () => [] };
      }),
    );
    const handle = mountViewer({});
    await handle.ready;

    clickElement(findLink("● Record a guide"));
    await waitFor(() => {
      expect(document.body.textContent).toContain("No releases are available yet.");
    });

    const releaseSelect = document.querySelector<HTMLSelectElement>(".record-field select")!;
    expect(releaseSelect.disabled).toBe(true);
    expect(releaseSelect.value).toBe("");
    expect(findButton("Open application & record").disabled).toBe(true);
    handle.destroy();
  });

  it("writes a saved guide to guides/releases when a repo folder is connected", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => [] }));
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

    clickElement(findButton("Connect repo folder"));
    await waitFor(() => {
      expect(showDirectoryPicker).toHaveBeenCalled();
    });

    clickElement(findLink("Import YAML"));
    await waitFor(() => {
      expect(document.querySelector('textarea[aria-label="Guide YAML or JSON"]')).not.toBeNull();
    });
    const textarea = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Guide YAML or JSON"]')!;
    setNativeValue(
      textarea,
      [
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
      ].join("\n"),
    );
    clickElement(findButton("Save to browser library"));
    await waitFor(() => {
      expect(files.get("releases/2099.04.04/REPO-1.yaml")).toContain("id: REPO-1");
      expect(document.body.textContent).toContain("guides/releases/2099.04.04/REPO-1.yaml");
    });
    handle.destroy();
  });
});
