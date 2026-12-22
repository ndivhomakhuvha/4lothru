import { mountEmbeddedViewer } from "../../../apps/viewer/src/embedded.js";

export interface ViewerOptions {
  guideBaseUrl?: string;
  viewerPath?: string | false;
}

export interface ViewerHandle {
  ready: Promise<void>;
  destroy(): void;
}

function normalizeViewerPath(viewerPath: string | false | undefined): string | null {
  if (viewerPath === false) return null;
  const raw = (viewerPath ?? "/4lothru").trim();
  if (!raw) return "/4lothru";
  const withLeading = raw.startsWith("/") ? raw : `/${raw}`;
  return withLeading.replace(/\/+$/, "") || "/";
}

/** Returns true when the current page should render the built-in viewer. */
export function isViewerRoute(pathname: string, viewerPath: string | false | undefined = "/4lothru"): boolean {
  const expected = normalizeViewerPath(viewerPath);
  if (!expected) return false;
  const actual = pathname.replace(/\/+$/, "") || "/";
  if (actual === expected) return true;
  return expected !== "/" && actual.startsWith(`${expected}/`);
}

export function normalizeGuideBaseUrl(guideBaseUrl: string | undefined): string {
  const trimmed = guideBaseUrl?.trim();
  if (!trimmed) return "/guides";
  return trimmed.replace(/\/+$/, "") || "/guides";
}

let activeViewer: ViewerHandle | null = null;

/**
 * Renders the built-in /4lothru viewer at the app's own origin. The built-in
 * viewer mounts the exact same React application as the standalone viewer
 * (`apps/viewer`), scoped to the host element, while using the browser's
 * local guide library, evidence store, and optional repo folder/local API.
 */
export function mountViewer(options: ViewerOptions = {}): ViewerHandle {
  activeViewer?.destroy();

  const baseUrl = normalizeGuideBaseUrl(options.guideBaseUrl);
  const previousBodyOverflow = document.body.style.overflow;
  document.body.style.overflow = "hidden";

  const root = document.createElement("div");
  root.id = "trail-viewer-root";
  root.className = "tg-viewer-root";
  root.setAttribute("role", "main");
  root.setAttribute("aria-label", "4lothru guide catalog");
  root.style.cssText = [
    "position: fixed",
    "inset: 0",
    "z-index: 2147483647",
    "overflow-y: auto",
    "overscroll-behavior: contain",
    "-webkit-overflow-scrolling: touch",
  ].join(";");
  document.body.appendChild(root);

  let destroyed = false;
  let resolveReady!: () => void;
  const ready = new Promise<void>((resolve) => {
    resolveReady = resolve;
  });

  const resolvedViewerPath = normalizeViewerPath(options.viewerPath);
  const viewerBasePath =
    resolvedViewerPath && resolvedViewerPath !== "/" ? resolvedViewerPath : "";
  const currentPath = window.location.pathname;
  const initialPath =
    viewerBasePath &&
    (currentPath === viewerBasePath || currentPath.startsWith(`${viewerBasePath}/`))
      ? `${currentPath.slice(viewerBasePath.length) || "/"}${window.location.search}${window.location.hash}`
      : `/${window.location.search}${window.location.hash}`;

  const embedded = mountEmbeddedViewer(root, {
    guideBaseUrl: baseUrl,
    viewerBasePath,
    initialPath,
    onReady: () => resolveReady(),
  });

  const handle: ViewerHandle = {
    ready,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      resolveReady();
      embedded.destroy();
      root.remove();
      document.body.style.overflow = previousBodyOverflow;
      if (activeViewer === handle) activeViewer = null;
    },
  };
  activeViewer = handle;
  return handle;
}
