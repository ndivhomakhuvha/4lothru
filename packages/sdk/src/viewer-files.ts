export interface WritableFileLike {
  write(data: string): Promise<void>;
  close(): Promise<void>;
}

export interface FileHandleLike {
  createWritable(): Promise<WritableFileLike>;
}

export interface DirectoryHandleLike {
  name: string;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirectoryHandleLike>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandleLike>;
  removeEntry?(name: string, options?: { recursive?: boolean }): Promise<void>;
}

interface WindowWithDirectoryPicker {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: "read" | "readwrite";
  }) => Promise<DirectoryHandleLike>;
}

const DB_NAME = "4lothru-files";
const DB_VERSION = 1;
const STORE_NAME = "handles";
const REPO_KEY = "repo-releases";
const REPO_ROOT_KEY = "repo-root";
const memoryHandles = new Map<string, DirectoryHandleLike>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

export function supportsRepoFolderPicker(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof (window as unknown as WindowWithDirectoryPicker).showDirectoryPicker === "function"
  );
}

export function resetRepoFolderMemory(): void {
  memoryHandles.clear();
}

async function loadHandle(key: string): Promise<DirectoryHandleLike | null> {
  const db = await openDatabase();
  if (!db) return memoryHandles.get(key) ?? null;
  try {
    return await new Promise<DirectoryHandleLike | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const request = tx.objectStore(STORE_NAME).get(key);
      request.onsuccess = () =>
        resolve((request.result as DirectoryHandleLike | undefined) ?? memoryHandles.get(key) ?? null);
      request.onerror = () => resolve(memoryHandles.get(key) ?? null);
    });
  } catch {
    return memoryHandles.get(key) ?? null;
  }
}

async function saveHandle(key: string, handle: DirectoryHandleLike): Promise<void> {
  memoryHandles.set(key, handle);
  const db = await openDatabase();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(handle, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Memory fallback already holds the handle for this session.
  }
}

async function clearHandle(key: string): Promise<void> {
  memoryHandles.delete(key);
  const db = await openDatabase();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Ignore.
  }
}

export async function loadRepoFolderHandle(): Promise<DirectoryHandleLike | null> {
  return loadHandle(REPO_KEY);
}

export async function saveRepoFolderHandle(handle: DirectoryHandleLike): Promise<void> {
  await saveHandle(REPO_KEY, handle);
}

export async function clearRepoFolderHandle(): Promise<void> {
  await clearHandle(REPO_KEY);
}

export async function loadRepoRootHandle(): Promise<DirectoryHandleLike | null> {
  return loadHandle(REPO_ROOT_KEY);
}

export async function saveRepoRootHandle(handle: DirectoryHandleLike): Promise<void> {
  await saveHandle(REPO_ROOT_KEY, handle);
}

export async function clearRepoRootHandle(): Promise<void> {
  await clearHandle(REPO_ROOT_KEY);
}

/** Accepts a project root, `guides/`, or `guides/releases/` folder and returns the releases folder handle. */
export async function resolveRepoReleasesHandle(
  selected: DirectoryHandleLike,
): Promise<DirectoryHandleLike> {
  if (selected.name === "releases") return selected;
  if (selected.name === "guides") {
    return selected.getDirectoryHandle("releases", { create: true });
  }
  try {
    const guides = await selected.getDirectoryHandle("guides", { create: false });
    return guides.getDirectoryHandle("releases", { create: true });
  } catch {
    try {
      return await selected.getDirectoryHandle("releases", { create: false });
    } catch {
      const guides = await selected.getDirectoryHandle("guides", { create: true });
      return guides.getDirectoryHandle("releases", { create: true });
    }
  }
}

export interface RepoFolderHandles {
  releases: DirectoryHandleLike;
  /** Project-root handle when the selected folder gives access to it. */
  root: DirectoryHandleLike | null;
}

export async function resolveRepoFolderHandles(selected: DirectoryHandleLike): Promise<RepoFolderHandles> {
  const releases = await resolveRepoReleasesHandle(selected);
  const root = selected.name === "releases" || selected.name === "guides" ? null : selected;
  return { releases, root };
}

export async function pickRepoFolderSelection(): Promise<RepoFolderHandles> {
  const picker = (window as unknown as WindowWithDirectoryPicker).showDirectoryPicker;
  if (!picker) {
    throw new Error(
      "This browser cannot write directly to repo folders. Use Download YAML and run `npx 4lothru import <file>`.",
    );
  }
  const selected = await picker({ id: "4lothru-guides", mode: "readwrite" });
  return resolveRepoFolderHandles(selected);
}

export async function pickRepoFolder(): Promise<DirectoryHandleLike> {
  return (await pickRepoFolderSelection()).releases;
}

export const DEFAULT_REPO_API_URL = "http://localhost:4317";

export async function detectRepoApi(baseUrl = DEFAULT_REPO_API_URL): Promise<string | null> {
  try {
    const response = await fetch(`${baseUrl}/__4lothru/health`, { method: "GET" });
    if (!response.ok) return null;
    const body = (await response.json()) as { ok?: unknown };
    return body?.ok === true ? baseUrl : null;
  } catch {
    return null;
  }
}

async function apiError(response: Response): Promise<Error> {
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === "string" && body.error.trim()) return new Error(body.error);
  } catch {
    // Fall back to status message.
  }
  return new Error(`Local 4lothru API request failed (${response.status}).`);
}

export async function writeGuideToApi(
  apiBaseUrl: string,
  guide: { release: string; id: string },
  yaml: string,
): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl}/__4lothru/guides`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ release: guide.release, id: guide.id, yaml }),
    });
  } catch {
    throw new Error("Could not reach the local 4lothru API. Keep `npx 4lothru api` running.");
  }
  if (!response.ok) throw await apiError(response);
  let writtenPath = guideRepoPath(guide.release, guide.id);
  try {
    const body = (await response.json()) as { path?: unknown };
    if (typeof body.path === "string" && body.path) writtenPath = body.path;
  } catch {
    // Use the deterministic path.
  }
  return writtenPath;
}

export async function removeGuideFromApi(
  apiBaseUrl: string,
  release: string,
  guideId: string,
): Promise<void> {
  await fetch(
    `${apiBaseUrl}/__4lothru/guides/${encodeURIComponent(release)}/${encodeURIComponent(guideId)}`,
    { method: "DELETE" },
  ).catch(() => undefined);
}

export async function createReleaseInApi(apiBaseUrl: string, release: string): Promise<void> {
  const response = await fetch(`${apiBaseUrl}/__4lothru/releases`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ release }),
  });
  if (!response.ok) throw await apiError(response);
}

export async function renameReleaseInApi(
  apiBaseUrl: string,
  oldRelease: string,
  newRelease: string,
): Promise<void> {
  const response = await fetch(`${apiBaseUrl}/__4lothru/releases/${encodeURIComponent(oldRelease)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ release: newRelease }),
  });
  if (!response.ok && response.status !== 404) throw await apiError(response);
}

export async function removeReleaseFromApi(apiBaseUrl: string, release: string): Promise<void> {
  await fetch(`${apiBaseUrl}/__4lothru/releases/${encodeURIComponent(release)}`, {
    method: "DELETE",
  }).catch(() => undefined);
}

export function guideRepoPath(release: string, guideId: string): string {
  return `guides/releases/${release}/${guideId}.yaml`;
}

export async function writeGuideYaml(
  releasesHandle: DirectoryHandleLike,
  guide: { release: string; id: string },
  yaml: string,
): Promise<string> {
  const releaseHandle = await releasesHandle.getDirectoryHandle(guide.release, { create: true });
  const fileHandle = await releaseHandle.getFileHandle(`${guide.id}.yaml`, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(yaml);
  await writable.close();
  return guideRepoPath(guide.release, guide.id);
}

export async function removeGuideYaml(
  releasesHandle: DirectoryHandleLike,
  release: string,
  guideId: string,
): Promise<void> {
  try {
    const releaseHandle = await releasesHandle.getDirectoryHandle(release, { create: false });
    if (releaseHandle.removeEntry) {
      await releaseHandle.removeEntry(`${guideId}.yaml`).catch(() => undefined);
      await releaseHandle.removeEntry(`${guideId}.yml`).catch(() => undefined);
    }
  } catch {
    // Release folder or file not present.
  }
}

export async function removeReleaseFolder(
  releasesHandle: DirectoryHandleLike,
  release: string,
): Promise<void> {
  if (!releasesHandle.removeEntry) return;
  await releasesHandle.removeEntry(release, { recursive: true }).catch(() => undefined);
}

export function evidenceRepoPath(evidence: { release: string; guideId: string; id: string }): string {
  return `evidence/${evidence.release}/${evidence.guideId}/${evidence.id}.json`;
}

function isSafeSegment(value: string): boolean {
  return value.length > 0 && value !== "." && value !== ".." && !/[\\/\0]/.test(value);
}

export async function writeEvidenceRunJson(
  root: DirectoryHandleLike,
  run: { release: string; guideId: string; id: string; [key: string]: unknown },
): Promise<string> {
  if (!isSafeSegment(run.release) || !isSafeSegment(run.guideId) || !isSafeSegment(run.id)) {
    throw new Error("Evidence contains an invalid release, guide id, or run id.");
  }
  const evidenceRoot = await root.getDirectoryHandle("evidence", { create: true });
  const releaseDir = await evidenceRoot.getDirectoryHandle(run.release, { create: true });
  const guideDir = await releaseDir.getDirectoryHandle(run.guideId, { create: true });
  const file = await guideDir.getFileHandle(`${run.id}.json`, { create: true });
  const writable = await file.createWritable();
  await writable.write(`${JSON.stringify(run, null, 2)}\n`);
  await writable.close();
  return evidenceRepoPath(run);
}

export async function removeEvidenceRunJson(
  root: DirectoryHandleLike,
  run: { release: string; guideId: string; id: string },
): Promise<void> {
  if (!isSafeSegment(run.release) || !isSafeSegment(run.guideId) || !isSafeSegment(run.id)) return;
  try {
    const evidenceRoot = await root.getDirectoryHandle("evidence", { create: false });
    const releaseDir = await evidenceRoot.getDirectoryHandle(run.release, { create: false });
    const guideDir = await releaseDir.getDirectoryHandle(run.guideId, { create: false });
    if (guideDir.removeEntry) await guideDir.removeEntry(`${run.id}.json`).catch(() => undefined);
  } catch {
    // Evidence file or folder not present.
  }
}

export async function saveEvidenceRunToApi(
  apiBaseUrl: string,
  run: { release: string; guideId: string; id: string; [key: string]: unknown },
): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl}/__4lothru/evidence`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ run }),
    });
  } catch {
    throw new Error("Could not reach the local 4lothru API. Keep `npx 4lothru api` running.");
  }
  if (!response.ok) throw await apiError(response);
  try {
    const body = (await response.json()) as { path?: unknown };
    if (typeof body.path === "string" && body.path) return body.path;
  } catch {
    // Use the deterministic path.
  }
  return evidenceRepoPath(run);
}

export async function removeEvidenceRunFromApi(
  apiBaseUrl: string,
  run: { release: string; guideId: string; id: string },
): Promise<void> {
  await fetch(
    `${apiBaseUrl}/__4lothru/evidence/${encodeURIComponent(run.release)}/${encodeURIComponent(run.guideId)}/${encodeURIComponent(run.id)}`,
    { method: "DELETE" },
  ).catch(() => undefined);
}
