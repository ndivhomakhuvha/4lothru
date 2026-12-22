export interface ViewerRuntimeConfig {
  /**
   * True when the React viewer is mounted inside the SDK's built-in /4lothru
   * route. Embedded mode stores guides/releases locally and through the
   * optional repo folder / local file API instead of dev-server endpoints.
   */
  embedded: boolean;
  guideBaseUrl: string;
  /** Path prefix where the embedded viewer is mounted (for example `/4lothru`). */
  viewerBasePath: string;
}

const DEFAULT_RUNTIME: ViewerRuntimeConfig = {
  embedded: false,
  guideBaseUrl: "/guides",
  viewerBasePath: "",
};

let runtime: ViewerRuntimeConfig = { ...DEFAULT_RUNTIME };
let notice = "";
let noticeListeners = new Set<(notice: string) => void>();
let readyCallback: (() => void) | null = null;
let readyNotified = false;

export function configureViewerRuntime(next: Partial<ViewerRuntimeConfig> = {}): void {
  runtime = { ...DEFAULT_RUNTIME, ...next };
  readyNotified = false;
  notice = "";
}

export function getViewerRuntime(): ViewerRuntimeConfig {
  return runtime;
}

export function normalizeGuideBaseUrl(value: string | undefined): string {
  const trimmed = value?.trim();
  if (!trimmed) return "/guides";
  return trimmed.replace(/\/+$/, "") || "/guides";
}

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export function isLocalHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return LOCAL_HOSTNAMES.has(normalized) || normalized.endsWith(".localhost");
}

/**
 * Authoring (creating releases, recording/importing guides, connecting repo
 * folders) is intentionally available only in local development. Deployed
 * environments are read-only testers.
 */
export function canAuthorLocally(config: ViewerRuntimeConfig = getViewerRuntime()): boolean {
  if (!config.embedded) return true;
  if (typeof window === "undefined") return false;
  return isLocalHostname(window.location.hostname);
}

/**
 * In the built-in viewer, guides run against the environment that is serving
 * the viewer (test.com stays test.com), preserving the recorded path/query.
 * The standalone dev viewer keeps the guide's original target URL, which may
 * point at a separate demo application origin.
 */
export function resolveGuideStartUrl(startUrl: string): URL {
  const url = new URL(startUrl, window.location.href);
  if (!getViewerRuntime().embedded) return url;
  return new URL(`${url.pathname}${url.search}${url.hash}`, window.location.origin);
}

export function guideResourceUrl(release: string, guideId: string): string {
  const base = normalizeGuideBaseUrl(runtime.guideBaseUrl);
  return `${base}/releases/${encodeURIComponent(release)}/${encodeURIComponent(guideId)}.json`;
}

export function catalogUrl(): string {
  return `${normalizeGuideBaseUrl(runtime.guideBaseUrl)}/index.json`;
}

/** Base URL the guide popup should return to after exit. */
export function viewerBaseUrl(): string {
  const prefix = runtime.viewerBasePath.replace(/\/+$/, "");
  return `${window.location.origin}${prefix}`;
}

export function setViewerNotice(message: string): void {
  notice = message;
  for (const listener of noticeListeners) listener(notice);
}

export function subscribeViewerNotice(listener: (notice: string) => void): () => void {
  noticeListeners.add(listener);
  listener(notice);
  return () => {
    noticeListeners.delete(listener);
  };
}

export function setViewerReadyCallback(callback: (() => void) | null): void {
  readyCallback = callback;
  readyNotified = false;
}

/** Called by the home screen once its first catalog load has rendered. */
export function markViewerReady(): void {
  if (readyNotified) return;
  readyNotified = true;
  readyCallback?.();
}

/** Test helper: clears module-level viewer runtime state. */
export function resetViewerRuntime(): void {
  runtime = { ...DEFAULT_RUNTIME };
  notice = "";
  noticeListeners = new Set();
  readyCallback = null;
  readyNotified = false;
}
