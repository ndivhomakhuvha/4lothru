export interface ViewerAppConfig {
  application: string;
  baseUrl: string;
  /** Optional remote service implementing the `/__4lothru/short-links` endpoints. */
  shortLinkApiBaseUrl: string | null;
  /** Optional remote service implementing the `/license/*` checkout endpoints. */
  licenseApiBaseUrl: string | null;
}

/**
 * Fallback used by the standalone viewer when the project has no
 * `4lothru.config.json` (for example while developing 4lothru itself).
 */
export const DEFAULT_VIEWER_APP_CONFIG: ViewerAppConfig = {
  application: "demo-bank",
  baseUrl: "http://localhost:3001/payments/new",
  shortLinkApiBaseUrl: null,
  licenseApiBaseUrl: null,
};

let configPromise: Promise<ViewerAppConfig> | null = null;

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function normalizeApiBaseUrl(value: unknown): string | null {
  const baseUrl = nonEmptyString(value);
  return baseUrl ? baseUrl.replace(/\/+$/, "") : null;
}

export function normalizeViewerAppConfig(raw: unknown): ViewerAppConfig {
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    application: nonEmptyString(value.application) ?? DEFAULT_VIEWER_APP_CONFIG.application,
    baseUrl: nonEmptyString(value.baseUrl) ?? DEFAULT_VIEWER_APP_CONFIG.baseUrl,
    shortLinkApiBaseUrl: normalizeApiBaseUrl(value.shortLinkApiBaseUrl),
    licenseApiBaseUrl: normalizeApiBaseUrl(value.licenseApiBaseUrl),
  };
}

/**
 * Loads the application defaults published from `4lothru.config.json`
 * (`public/4lothru.config.json` in deployed apps, or served by the dev
 * middleware). Falls back to the demo defaults when no config is available.
 */
export function loadViewerAppConfig(): Promise<ViewerAppConfig> {
  if (configPromise) return configPromise;
  configPromise = (async () => {
    try {
      const response = await fetch("/4lothru.config.json", { credentials: "same-origin" });
      if (!response.ok) return DEFAULT_VIEWER_APP_CONFIG;
      return normalizeViewerAppConfig(await response.json());
    } catch {
      return DEFAULT_VIEWER_APP_CONFIG;
    }
  })();
  return configPromise;
}

/** Test helper: clears the cached config response. */
export function resetViewerAppConfigCache(): void {
  configPromise = null;
}
