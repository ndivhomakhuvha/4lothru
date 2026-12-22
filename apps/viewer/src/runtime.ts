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
