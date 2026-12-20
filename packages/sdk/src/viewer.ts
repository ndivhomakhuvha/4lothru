import {
  GuideCatalogSchema,
  type GuideCatalogEntry,
} from "../../guide-schema/src/index.js";

const STYLE_ID = "trail-viewer-styles";

const STYLES = `
.tg-viewer-root {
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  overflow-y: auto;
  background: #0f111a;
  color: #f4f5f7;
  font: 14px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  pointer-events: auto;
}
.tg-viewer-root *, .tg-viewer-root *::before, .tg-viewer-root *::after { box-sizing: border-box; }
.tg-viewer-page { width: 100%; max-width: 900px; margin: 0 auto; padding: 48px 24px 64px; }
.tg-viewer-header { margin-bottom: 28px; }
.tg-viewer-eyebrow {
  margin: 0 0 8px;
  color: #7f9cff;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}
.tg-viewer-title { margin: 0 0 10px; font-size: 32px; line-height: 1.15; }
.tg-viewer-hint { margin: 0; color: #9aa1b5; font-size: 14px; }
.tg-viewer-root code {
  padding: 2px 6px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.08);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
}
.tg-viewer-release { margin-top: 28px; }
.tg-viewer-release-title {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin: 0 0 12px;
  font-size: 18px;
}
.tg-viewer-release-count { color: #9aa1b5; font-size: 12px; font-weight: 500; }
.tg-viewer-list { display: grid; gap: 12px; }
.tg-viewer-guide {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 20px 24px;
  color: inherit;
  background: #171a26;
  border: 1px solid #252a3b;
  border-radius: 12px;
  text-decoration: none;
}
.tg-viewer-guide:hover, .tg-viewer-guide:focus-visible {
  border-color: #4f7cff;
  background: #1d2232;
  outline: none;
}
.tg-viewer-guide-title { margin: 0 0 8px; font-size: 18px; }
.tg-viewer-guide-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin: 0;
  color: #9aa1b5;
  font-size: 13px;
}
.tg-viewer-guide-action { color: #9aa1b5; font-size: 13px; white-space: nowrap; }
.tg-viewer-guide:hover .tg-viewer-guide-action, .tg-viewer-guide:focus-visible .tg-viewer-guide-action { color: #fff; }
.tg-viewer-badge {
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  padding: 2px 8px;
  font-size: 11px;
  font-weight: 700;
  text-transform: capitalize;
}
.tg-viewer-badge-superseded { background: rgba(255, 196, 87, 0.16); color: #ffc457; }
.tg-viewer-badge-archived { background: rgba(255, 255, 255, 0.08); color: #9aa1b5; }
.tg-viewer-error {
  padding: 22px 24px;
  background: #171a26;
  border: 1px solid #3a2630;
  border-radius: 12px;
}
.tg-viewer-error h2 { margin: 0 0 8px; color: #ff6b6b; font-size: 18px; }
.tg-viewer-error p { margin: 0 0 10px; color: #d4d7e2; }
.tg-viewer-retry {
  appearance: none;
  margin-top: 8px;
  border: 1px solid #4f7cff;
  border-radius: 8px;
  padding: 8px 14px;
  background: #4f7cff;
  color: #fff;
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.tg-viewer-retry:hover { background: #3f6ce0; }
.tg-viewer-retry:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
@media (max-width: 600px) {
  .tg-viewer-page { padding: 28px 16px 48px; }
  .tg-viewer-guide { align-items: flex-start; padding: 16px; }
  .tg-viewer-guide-action { display: none; }
}
`;

function injectStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = STYLES;
  document.head.appendChild(style);
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function normalizeViewerPath(viewerPath: string | false | undefined): string | null {
  if (viewerPath === false) return null;
  const raw = (viewerPath ?? "/4lothru").trim();
  if (!raw) return "/4lothru";
  const withLeading = raw.startsWith("/") ? raw : `/${raw}`;
  return withLeading.replace(/\/+$/, "") || "/";
}

/** Returns true when the current page should render the built-in guide catalog. */
export function isViewerRoute(pathname: string, viewerPath: string | false | undefined = "/4lothru"): boolean {
  const expected = normalizeViewerPath(viewerPath);
  if (!expected) return false;
  const actual = pathname.replace(/\/+$/, "") || "/";
  return actual === expected;
}

export function normalizeGuideBaseUrl(guideBaseUrl: string | undefined): string {
  const trimmed = guideBaseUrl?.trim();
  if (!trimmed) return "/guides";
  return trimmed.replace(/\/+$/, "") || "/guides";
}

function startHref(entry: GuideCatalogEntry): string {
  try {
    const url = new URL(entry.startUrl, window.location.href);
    url.searchParams.set("trail", entry.id);
    url.searchParams.set("release", entry.release);
    return url.toString();
  } catch {
    return entry.startUrl;
  }
}

export interface ViewerOptions {
  guideBaseUrl?: string;
}

export interface ViewerHandle {
  ready: Promise<void>;
  destroy(): void;
}

let activeViewer: ViewerHandle | null = null;

/**
 * Renders the built-in guide catalog at the app's own origin. Guide assets are
 * loaded from `<guideBaseUrl>/index.json` (default `/guides`), so every
 * environment shows the guides deployed with it.
 */
export function mountViewer(options: ViewerOptions = {}): ViewerHandle {
  activeViewer?.destroy();
  injectStyles();

  const baseUrl = normalizeGuideBaseUrl(options.guideBaseUrl);
  const catalogUrl = `${baseUrl}/index.json`;
  const previousBodyOverflow = document.body.style.overflow;
  document.body.style.overflow = "hidden";

  const root = el("div", "tg-viewer-root");
  root.id = "trail-viewer-root";
  root.setAttribute("role", "main");
  root.setAttribute("aria-label", "4lothru guide catalog");
  const page = el("div", "tg-viewer-page");
  root.appendChild(page);
  document.body.appendChild(root);

  let destroyed = false;
  let requestId = 0;

  function renderHeader(): HTMLElement {
    const header = el("header", "tg-viewer-header");
    header.append(
      el("p", "tg-viewer-eyebrow", "4lothru · interactive guides"),
      el("h1", "tg-viewer-title", "Guides"),
    );
    const hint = el("p", "tg-viewer-hint");
    hint.append(document.createTextNode("Showing guides deployed for this environment. Catalog: "));
    const catalogCode = el("code", undefined, catalogUrl);
    hint.append(catalogCode);
    header.appendChild(hint);
    return header;
  }

  function renderCatalog(entries: GuideCatalogEntry[]): void {
    const content = el("div", "tg-viewer-content");
    if (entries.length === 0) {
      content.appendChild(
        el("p", "tg-viewer-hint", "No guides are available for this environment yet."),
      );
      page.replaceChildren(renderHeader(), content);
      return;
    }

    const releases = new Map<string, GuideCatalogEntry[]>();
    for (const entry of entries) {
      const current = releases.get(entry.release) ?? [];
      current.push(entry);
      releases.set(entry.release, current);
    }

    for (const [release, releaseGuides] of [...releases.entries()].sort(([a], [b]) => b.localeCompare(a))) {
      const section = el("section", "tg-viewer-release");
      const heading = el("h2", "tg-viewer-release-title");
      heading.append(
        document.createTextNode(release),
        el(
          "span",
          "tg-viewer-release-count",
          `${releaseGuides.length} ${releaseGuides.length === 1 ? "guide" : "guides"}`,
        ),
      );
      const list = el("div", "tg-viewer-list");

      for (const guide of releaseGuides
        .slice()
        .sort((a, b) => `${a.title} ${a.id}`.localeCompare(`${b.title} ${b.id}`))) {
        const link = el("a", "tg-viewer-guide");
        link.href = startHref(guide);
        link.dataset.guideId = guide.id;
        link.dataset.release = guide.release;

        const summary = el("div", "tg-viewer-guide-summary");
        summary.append(
          el("h3", "tg-viewer-guide-title", guide.title),
        );
        const meta = el("p", "tg-viewer-guide-meta");
        meta.append(
          el(
            "span",
            undefined,
            `${guide.id} · ${guide.application} · ${guide.stepCount} ${
              guide.stepCount === 1 ? "step" : "steps"
            }`,
          ),
        );
        if (guide.status !== "active") {
          meta.appendChild(el("span", `tg-viewer-badge tg-viewer-badge-${guide.status}`, guide.status));
        }
        summary.appendChild(meta);
        link.append(summary, el("span", "tg-viewer-guide-action", "Start guide →"));
        list.appendChild(link);
      }

      section.append(heading, list);
      content.appendChild(section);
    }

    page.replaceChildren(renderHeader(), content);
  }

  function renderError(error: unknown): void {
    const content = el("div", "tg-viewer-error");
    const heading = el("h2", undefined, "Unable to load guides");
    const message = el("p");
    message.append(document.createTextNode("Check that the guide catalog is available at "));
    message.append(el("code", undefined, catalogUrl));
    message.append(document.createTextNode("."));
    const detail = el(
      "p",
      "tg-viewer-hint",
      error instanceof Error ? error.message : "The guide catalog request failed.",
    );
    const retry = el("button", "tg-viewer-retry", "Retry");
    retry.type = "button";
    retry.addEventListener("click", () => {
      void load();
    });
    content.append(heading, message, detail, retry);
    page.replaceChildren(renderHeader(), content);
  }

  async function load(): Promise<void> {
    const current = ++requestId;
    const loading = el("p", "tg-viewer-hint", "Loading guides…");
    page.replaceChildren(renderHeader(), loading);

    try {
      const response = await fetch(catalogUrl, { credentials: "same-origin" });
      if (current !== requestId || destroyed) return;
      if (!response.ok) throw new Error(`Guide catalog request failed with ${response.status}.`);
      const parsed = GuideCatalogSchema.safeParse(await response.json());
      if (current !== requestId || destroyed) return;
      if (!parsed.success) throw new Error("Guide catalog has an invalid format.");
      renderCatalog(parsed.data);
    } catch (error) {
      if (current !== requestId || destroyed) return;
      renderError(error);
    }
  }

  const ready = load();

  const handle: ViewerHandle = {
    ready,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      requestId += 1;
      root.remove();
      document.body.style.overflow = previousBodyOverflow;
      if (activeViewer === handle) activeViewer = null;
    },
  };
  activeViewer = handle;
  return handle;
}
