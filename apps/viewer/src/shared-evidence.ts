import { EvidenceRunSchema, type EvidenceRun } from "@4lothru/guide-schema";
import { loadViewerAppConfig } from "./app-config";
import { getViewerRuntime } from "./runtime";
import { getEvidenceApiBaseUrl } from "./repo";
import { removeEvidenceRunFromApi, saveEvidenceRunToApi } from "./repo-files";

export type SharedEvidenceIdentity = Pick<EvidenceRun, "release" | "guideId" | "id">;
export type SharedEvidenceCollection = Pick<EvidenceRun, "release" | "guideId">;

export function sharedEvidenceRoute(evidence: SharedEvidenceIdentity): string {
  return `/shared-evidence/${encodeURIComponent(evidence.release)}/${encodeURIComponent(evidence.guideId)}/${encodeURIComponent(evidence.id)}`;
}

export function sharedEvidenceDataUrl(evidence: SharedEvidenceIdentity): string {
  return `${sharedEvidenceRoute(evidence)}.json`;
}

export function sharedEvidenceCollectionRoute(collection?: SharedEvidenceCollection): string {
  if (!collection) return "/shared-evidence";
  return `/shared-evidence/${encodeURIComponent(collection.release)}/${encodeURIComponent(collection.guideId)}`;
}

export function sharedEvidenceCollectionDataUrl(collection?: SharedEvidenceCollection): string {
  return `${sharedEvidenceCollectionRoute(collection)}/index.json`;
}

/** Persists runs to the viewer server's local shared-evidence folder and returns their share paths. */
export async function shareEvidenceRuns(runs: EvidenceRun[]): Promise<string[]> {
  if (getViewerRuntime().embedded) {
    const apiBase = await getEvidenceApiBaseUrl();
    if (apiBase) {
      for (const run of runs) {
        await saveEvidenceRunToApi(apiBase, run);
      }
    }
    return runs.map(sharedEvidenceRoute);
  }

  let response: Response;
  try {
    response = await fetch("/__4lothru/shared-evidence", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ runs }),
    });
  } catch {
    throw new Error("Could not reach the local viewer server. Keep the viewer running while sharing evidence.");
  }

  if (!response.ok) {
    let detail = "";
    try {
      const body = (await response.json()) as { error?: unknown };
      if (typeof body.error === "string") detail = body.error;
    } catch {
      // Fall back to the generic message below.
    }
    throw new Error(detail || `Could not share evidence (${response.status}). Keep the local viewer server running.`);
  }

  try {
    const body = (await response.json()) as { runs?: Array<{ url?: unknown }> };
    const routes = Array.isArray(body.runs)
      ? body.runs
          .map((entry) => entry.url)
          .filter((url): url is string => typeof url === "string" && url.startsWith("/shared-evidence/"))
      : [];
    if (routes.length > 0) return routes;
  } catch {
    // Use the deterministic routes when the response body is unavailable.
  }
  return runs.map(sharedEvidenceRoute);
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

interface ShareImagePreset {
  maxDimension: number;
  quality: number;
}

// Shared links carry their own screenshots, so keep them compact. The encoder
// picks the highest-quality preset (starting from a sensible one for the number
// of screenshots) that keeps the payload under the budget.
const SHARE_IMAGE_PRESETS: ShareImagePreset[] = [
  { maxDimension: 1280, quality: 0.5 },
  { maxDimension: 960, quality: 0.45 },
  { maxDimension: 800, quality: 0.4 },
  { maxDimension: 640, quality: 0.35 },
  { maxDimension: 480, quality: 0.3 },
  { maxDimension: 400, quality: 0.25 },
  { maxDimension: 320, quality: 0.2 },
  { maxDimension: 240, quality: 0.15 },
];
const MAX_SHARE_HASH_LENGTH = 5_000;
const COMPRESSIBLE_IMAGE_DATA_URL = /^data:image\/(?:jpeg|jpg|png|webp|gif|bmp|avif);/i;

export function screenshotFileExtension(dataUrl: string | undefined): string {
  const match = dataUrl?.match(/^data:image\/([a-z0-9.+-]+);/i);
  if (!match?.[1]) return "jpg";
  const subtype = match[1].toLowerCase();
  if (subtype === "jpeg") return "jpg";
  if (subtype === "svg+xml") return "svg";
  return subtype;
}

function supportsImageReencoding(): boolean {
  if (typeof document === "undefined" || typeof Image === "undefined") return false;
  if (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent)) return false;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    return typeof canvas.toDataURL === "function" && canvas.getContext("2d") !== null;
  } catch {
    return false;
  }
}

function loadImageElement(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not load the screenshot."));
    image.src = source;
  });
}

async function reencodeImageForShare(
  source: string,
  preset: ShareImagePreset,
): Promise<string | undefined> {
  if (!COMPRESSIBLE_IMAGE_DATA_URL.test(source)) return undefined;
  try {
    const image = await loadImageElement(source);
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (width <= 0 || height <= 0) return undefined;
    const scale = Math.min(1, preset.maxDimension / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) return undefined;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    let result = canvas.toDataURL("image/webp", preset.quality);
    if (!result.startsWith("data:image/webp")) {
      result = canvas.toDataURL("image/jpeg", preset.quality);
    }
    if (!result.startsWith("data:image/") || result.length >= source.length) return undefined;
    return result;
  } catch {
    return undefined;
  }
}

async function compactRunsForShare(runs: EvidenceRun[], preset: ShareImagePreset): Promise<EvidenceRun[]> {
  const cache = new Map<string, Promise<string | undefined>>();
  const compactImage = (source: string | undefined): Promise<string | undefined> | undefined => {
    if (!source) return undefined;
    let pending = cache.get(source);
    if (!pending) {
      pending = reencodeImageForShare(source, preset);
      cache.set(source, pending);
    }
    return pending;
  };

  return Promise.all(
    runs.map(async (run) => {
      const [completionScreenshot, steps] = await Promise.all([
        compactImage(run.completionScreenshot),
        Promise.all(
          run.steps.map(async (step) => {
            if (!step.screenshot) return step;
            const screenshot = await compactImage(step.screenshot);
            return screenshot ? { ...step, screenshot } : step;
          }),
        ),
      ]);
      return {
        ...run,
        ...(completionScreenshot ? { completionScreenshot } : {}),
        steps,
      };
    }),
  );
}

async function encodeRunsPayload(runs: EvidenceRun[]): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(runs));
  if (typeof CompressionStream !== "undefined") {
    try {
      const compressed = await new Response(
        new Blob([bytes as unknown as BlobPart]).stream().pipeThrough(new CompressionStream("gzip")),
      ).arrayBuffer();
      return `z${bytesToBase64Url(new Uint8Array(compressed))}`;
    } catch {
      // Fall through to an uncompressed payload.
    }
  }
  return `j${bytesToBase64Url(bytes)}`;
}

function countRunScreenshots(runs: EvidenceRun[]): number {
  let count = 0;
  for (const run of runs) {
    if (run.completionScreenshot) count += 1;
    for (const step of run.steps) {
      if (step.screenshot) count += 1;
    }
  }
  return count;
}

async function encodeEvidencePayload(runs: EvidenceRun[]): Promise<string> {
  const screenshotCount = countRunScreenshots(runs);
  if (screenshotCount > 0 && supportsImageReencoding()) {
    const startIndex = Math.min(SHARE_IMAGE_PRESETS.length - 1, Math.floor(Math.log2(screenshotCount)));
    let smallest: string | undefined;
    for (let index = startIndex; index < SHARE_IMAGE_PRESETS.length; index += 1) {
      const compact = await compactRunsForShare(runs, SHARE_IMAGE_PRESETS[index]!);
      const payload = await encodeRunsPayload(compact);
      if (payload.length + "evidence=".length <= MAX_SHARE_HASH_LENGTH) return payload;
      smallest = payload;
    }
    if (smallest) return smallest;
  }
  return encodeRunsPayload(runs);
}

/** Decodes a self-contained evidence payload from a shared link's `#evidence=...` hash. */
export async function decodeEvidenceShareHash(hash: string): Promise<EvidenceRun[] | null> {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!raw.startsWith("evidence=")) return null;
  const payload = raw.slice("evidence=".length);
  if (!payload) throw new Error("The shared evidence link is missing its evidence payload.");
  const mode = payload[0];
  const data = base64UrlToBytes(payload.slice(1));
  let bytes = data;
  if (mode === "z") {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("This browser cannot decompress the shared evidence link.");
    }
    bytes = new Uint8Array(
      await new Response(
        new Blob([data as unknown as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip")),
      ).arrayBuffer(),
    );
  } else if (mode !== "j") {
    throw new Error("The shared evidence link has an unsupported format.");
  }
  let rawData: unknown;
  try {
    rawData = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error("The shared evidence link is not valid JSON.");
  }
  return parseRuns(rawData);
}

async function encodeEvidenceShareRoute(runs: EvidenceRun[], route: string): Promise<string> {
  const payload = await encodeEvidencePayload(runs);
  return `${route}#evidence=${payload}`;
}

async function configuredShortLinkApiBaseUrl(): Promise<string | null> {
  if (!getViewerRuntime().embedded) return null;
  try {
    return (await loadViewerAppConfig()).shortLinkApiBaseUrl;
  } catch {
    return null;
  }
}

async function createShortEvidenceLink(apiBase: string, runs: EvidenceRun[]): Promise<string | null> {
  try {
    const response = await fetch(`${apiBase}/__4lothru/short-links`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ runs }),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { id?: unknown; url?: unknown };
    if (typeof body.url === "string" && body.url.startsWith("/")) return body.url;
    if (typeof body.id === "string" && body.id) return `/s/${encodeURIComponent(body.id)}`;
    return null;
  } catch {
    return null;
  }
}

/**
 * Creates a shareable evidence route. In the embedded viewer with the local
 * 4lothru service it writes the run files and stores a short link; if the
 * short-link server is unavailable (or on deployed static environments) it
 * falls back to embedding the compressed evidence in the link hash so anyone
 * with the link can open it without a backend.
 */
export async function shareEvidenceLink(runs: EvidenceRun[], targetRoute: string): Promise<string> {
  if (getViewerRuntime().embedded) {
    const apiBase = await getEvidenceApiBaseUrl();
    if (apiBase) {
      for (const run of runs) {
        await saveEvidenceRunToApi(apiBase, run).catch(() => undefined);
      }
      const shortRoute = await createShortEvidenceLink(apiBase, runs);
      if (shortRoute) return shortRoute;
    }
    const configuredApiBase = await configuredShortLinkApiBaseUrl();
    if (configuredApiBase && configuredApiBase !== apiBase) {
      const shortRoute = await createShortEvidenceLink(configuredApiBase, runs);
      if (shortRoute) return shortRoute;
    }
    return encodeEvidenceShareRoute(runs, targetRoute);
  }
  await shareEvidenceRuns(runs);
  return targetRoute;
}

/** Loads runs stored by the local or configured remote short-link service. */
export async function loadShortLinkRuns(shortId: string): Promise<EvidenceRun[]> {
  const apiBase = (await getEvidenceApiBaseUrl()) ?? (await configuredShortLinkApiBaseUrl());
  if (!apiBase) {
    throw new Error(
      "The 4lothru short-link service is not available. Start your app with `4lothru dev` (or run `npx 4lothru api`) for local short links, or configure shortLinkApiBaseUrl in 4lothru.config.json, and reload this link.",
    );
  }
  let response: Response;
  try {
    response = await fetch(`${apiBase}/__4lothru/short-links/${encodeURIComponent(shortId)}`);
  } catch {
    throw new Error("Could not reach the 4lothru short-link service. Keep it running and reload this link.");
  }
  if (response.status === 404) {
    throw new Error("This short evidence link was not found. It may have been removed from the local short-link server.");
  }
  if (!response.ok) throw new Error(`Could not load this short evidence link (${response.status}).`);
  let raw: unknown;
  try {
    raw = await response.json();
  } catch {
    throw new Error("The short evidence link is not valid JSON.");
  }
  return parseRuns(raw);
}

export async function shareEvidenceRun(run: EvidenceRun): Promise<string> {
  return shareEvidenceLink([run], sharedEvidenceRoute(run));
}

/** Updates an already-shared run file. Returns false when the run has not been shared. */
export async function updateSharedEvidenceRun(run: EvidenceRun): Promise<boolean> {
  if (getViewerRuntime().embedded) {
    const apiBase = await getEvidenceApiBaseUrl();
    if (!apiBase) return false;
    try {
      await saveEvidenceRunToApi(apiBase, run);
      return true;
    } catch {
      return false;
    }
  }
  try {
    const response = await fetch(sharedEvidenceDataUrl(run), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(run),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/** Deletes the shared run file if it exists. */
export async function deleteSharedEvidenceRun(evidence: SharedEvidenceIdentity): Promise<boolean> {
  if (getViewerRuntime().embedded) {
    const apiBase = await getEvidenceApiBaseUrl();
    if (!apiBase) return false;
    await removeEvidenceRunFromApi(apiBase, evidence);
    return true;
  }
  try {
    const response = await fetch(sharedEvidenceDataUrl(evidence), { method: "DELETE" });
    if (!response.ok) return false;
    const body = (await response.json()) as { deleted?: unknown };
    return body.deleted === true;
  } catch {
    return false;
  }
}

function parseRuns(raw: unknown): EvidenceRun[] {
  const list =
    Array.isArray(raw)
      ? raw
      : raw && typeof raw === "object" && Array.isArray((raw as { runs?: unknown }).runs)
        ? (raw as { runs: unknown[] }).runs
        : raw && typeof raw === "object" && "id" in raw
          ? [raw]
          : null;
  if (!list) throw new Error("The shared evidence file has an invalid format.");

  const runs: EvidenceRun[] = [];
  for (const entry of list) {
    const parsed = EvidenceRunSchema.safeParse(entry);
    if (!parsed.success) throw new Error("The shared evidence file is invalid.");
    runs.push(parsed.data);
  }
  return runs;
}

export async function loadSharedEvidenceRuns(options: {
  release?: string;
  guideId?: string;
  runId?: string;
}): Promise<EvidenceRun[]> {
  const { release, guideId, runId } = options;
  if (getViewerRuntime().embedded) {
    const apiBase = await getEvidenceApiBaseUrl();
    if (apiBase) {
      const segments = [release, guideId, runId]
        .filter((value): value is string => Boolean(value))
        .map((value) => encodeURIComponent(value));
      const response = await fetch(`${apiBase}/__4lothru/evidence${segments.length ? `/${segments.join("/")}` : ""}`);
      if (response.status === 404) {
        throw new Error("This shared evidence was not found. Start the guide or share a run first.");
      }
      if (!response.ok) throw new Error(`Could not load evidence (${response.status}).`);
      let raw: unknown;
      try {
        raw = await response.json();
      } catch {
        throw new Error("The evidence file is not valid JSON.");
      }
      return parseRuns(raw);
    }
  }
  const route =
    release && guideId && runId
      ? sharedEvidenceDataUrl({ release, guideId, id: runId })
      : release && guideId
        ? sharedEvidenceCollectionDataUrl({ release, guideId })
        : sharedEvidenceCollectionDataUrl();

  let response: Response;
  try {
    response = await fetch(route);
  } catch {
    throw new Error("Could not reach the local viewer server. Keep the viewer running to open shared evidence.");
  }

  if (response.status === 404) {
    throw new Error("This shared evidence was not found. It may not have been shared from this viewer folder yet.");
  }
  if (!response.ok) {
    throw new Error(`Could not load shared evidence (${response.status}).`);
  }

  let raw: unknown;
  try {
    raw = await response.json();
  } catch {
    throw new Error("The shared evidence file is not valid JSON.");
  }

  return parseRuns(raw);
}
