import { EvidenceRunSchema, type EvidenceRun } from "@4lothru/guide-schema";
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

async function encodeEvidencePayload(runs: EvidenceRun[]): Promise<string> {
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

/**
 * Creates a shareable evidence route. In the embedded viewer with a local API
 * it writes the run files; otherwise (including deployed static environments)
 * it embeds the compressed evidence in the link hash so anyone with the link
 * can open it without a backend.
 */
export async function shareEvidenceLink(runs: EvidenceRun[], targetRoute: string): Promise<string> {
  if (getViewerRuntime().embedded) {
    const apiBase = await getEvidenceApiBaseUrl();
    if (apiBase) {
      for (const run of runs) {
        await saveEvidenceRunToApi(apiBase, run).catch(() => undefined);
      }
    }
    // Always include the evidence payload in the link so it works on deployed
    // environments and on local machines even without the local API running.
    return encodeEvidenceShareRoute(runs, targetRoute);
  }
  await shareEvidenceRuns(runs);
  return targetRoute;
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
