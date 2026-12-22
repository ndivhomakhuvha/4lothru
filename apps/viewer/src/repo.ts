import { useEffect, useState } from "react";
import { stringifyGuideYaml, type EvidenceRun, type Guide } from "@4lothru/guide-schema";
import { loadLocalGuides, saveLocalGuide } from "./library";
import {
  clearRepoRootHandle,
  createReleaseInApi,
  detectRepoApi,
  evidenceRepoPath,
  guideRepoPath,
  loadRepoFolderHandle,
  loadRepoRootHandle,
  pickRepoFolderSelection,
  removeEvidenceRunFromApi,
  removeEvidenceRunJson,
  removeGuideFromApi,
  removeGuideYaml,
  removeReleaseFolder,
  removeReleaseFromApi,
  renameReleaseInApi,
  saveEvidenceRunToApi,
  saveRepoFolderHandle,
  saveRepoRootHandle,
  supportsRepoFolderPicker,
  writeEvidenceRunJson,
  writeGuideToApi,
  writeGuideYaml,
  type DirectoryHandleLike,
} from "./repo-files";
import { getViewerRuntime, isLocalHostname } from "./runtime";

const REPO_API_PREFERENCE_KEY = "4lothru:repo-api";

export type RepoDestinationKind = "folder" | "api" | null;

export interface RepoStatus {
  connected: boolean;
  kind: RepoDestinationKind;
}

let repoFolder: DirectoryHandleLike | null = null;
let repoRoot: DirectoryHandleLike | null = null;
let repoApiBase: string | null = null;
let initialized = false;
let initPromise: Promise<void> | null = null;
let statusRevision = 0;
const syncedEvidenceIds = new Set<string>();
const statusListeners = new Set<(status: RepoStatus) => void>();

function repoApiPreferred(): boolean {
  try {
    return window.localStorage?.getItem(REPO_API_PREFERENCE_KEY) === "1";
  } catch {
    return false;
  }
}

function setRepoApiPreference(enabled: boolean): void {
  try {
    if (enabled) window.localStorage?.setItem(REPO_API_PREFERENCE_KEY, "1");
    else window.localStorage?.removeItem(REPO_API_PREFERENCE_KEY);
  } catch {
    // Ignore storage failures.
  }
}

function currentStatus(): RepoStatus {
  if (repoFolder) return { connected: true, kind: "folder" };
  if (repoApiBase) return { connected: true, kind: "api" };
  return { connected: false, kind: null };
}

function notifyRepoStatus(): void {
  statusRevision += 1;
  const status = currentStatus();
  for (const listener of statusListeners) listener(status);
}

export function getRepoStatus(): RepoStatus {
  return currentStatus();
}

export function getRepoStatusRevision(): number {
  return statusRevision;
}

export function subscribeRepoStatus(listener: (status: RepoStatus) => void): () => void {
  statusListeners.add(listener);
  listener(currentStatus());
  return () => {
    statusListeners.delete(listener);
  };
}

/**
 * Loads a previously connected repo folder handle or local API preference.
 * Safe to call repeatedly; the first call does the async work.
 */
export function initializeRepoConnection(): Promise<void> {
  if (initialized) return initPromise ?? Promise.resolve();
  initialized = true;
  initPromise = Promise.all([
    loadRepoFolderHandle().then((handle) => {
      if (handle) repoFolder = handle;
    }),
    loadRepoRootHandle().then((handle) => {
      if (handle) repoRoot = handle;
    }),
    repoApiPreferred()
      ? detectRepoApi().then((apiBase) => {
          if (apiBase) repoApiBase = apiBase;
        })
      : Promise.resolve(),
  ])
    .then(() => notifyRepoStatus())
    .catch(() => undefined);
  return initPromise;
}

/** Test helper: clears the in-memory repo destination state. */
export function resetRepoConnectionState(): void {
  repoFolder = null;
  repoRoot = null;
  repoApiBase = null;
  initialized = false;
  initPromise = null;
  statusRevision = 0;
  syncedEvidenceIds.clear();
}

export function hasRepoDestination(): boolean {
  return Boolean(repoFolder || repoApiBase);
}

export function repoDestinationLabel(): string {
  return repoFolder ? "repo folder" : repoApiBase ? "local 4lothru API" : "no repo destination";
}

export function guideRepoPathFor(guide: { release: string; id: string }): string {
  return guideRepoPath(guide.release, guide.id);
}

export async function connectRepoFolder(): Promise<string> {
  try {
    if (!supportsRepoFolderPicker()) {
      const apiBase = repoApiBase ?? (await detectRepoApi());
      if (!apiBase) {
        return "This browser cannot write directly to repo folders. Start `npx 4lothru api` in a terminal, then click Connect repo folder again. Alternatively use Download YAML + `npx 4lothru import <file>`.";
      }
      repoApiBase = apiBase;
      repoFolder = null;
      setRepoApiPreference(true);
      notifyRepoStatus();
      const existing = loadLocalGuides();
      let savedCount = 0;
      const failures: string[] = [];
      for (const guide of existing) {
        try {
          await writeGuideToApi(apiBase, guide, stringifyGuideYaml(guide));
          savedCount += 1;
        } catch (error) {
          failures.push(`${guide.id}: ${error instanceof Error ? error.message : "write failed"}`);
        }
      }
      if (savedCount > 0) {
        return `Local 4lothru API connected. Saved ${savedCount} existing guide(s) under guides/releases. New and edited guides are also saved there automatically.`;
      }
      if (failures.length > 0) {
        return `Local 4lothru API connected, but some guides could not be written: ${failures.join("; ")}`;
      }
      return "Local 4lothru API connected. New and edited guides are saved under guides/releases/<release>/<id>.yaml.";
    }

    const selection = await pickRepoFolderSelection();
    const handle = selection.releases;
    await saveRepoFolderHandle(handle);
    repoFolder = handle;
    repoRoot = selection.root;
    if (repoRoot) await saveRepoRootHandle(repoRoot);
    else await clearRepoRootHandle();
    repoApiBase = null;
    setRepoApiPreference(false);
    notifyRepoStatus();
    const existing = loadLocalGuides();
    let savedCount = 0;
    const failures: string[] = [];
    for (const guide of existing) {
      try {
        await writeGuideYaml(handle, guide, stringifyGuideYaml(guide));
        savedCount += 1;
      } catch (error) {
        failures.push(`${guide.id}: ${error instanceof Error ? error.message : "write failed"}`);
      }
    }
    if (savedCount > 0) {
      return `Repo folder connected. Saved ${savedCount} existing guide(s) under guides/releases. New and edited guides are also saved there automatically.`;
    }
    if (failures.length > 0) {
      return `Repo folder connected, but some guides could not be written: ${failures.join("; ")}`;
    }
    return "Repo folder connected. New and edited guides are saved under guides/releases/<release>/<id>.yaml.";
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return "Repo folder connection cancelled.";
    }
    return error instanceof Error
      ? error.message
      : "Could not connect a repo folder. Use Download YAML and run `npx 4lothru import <file>`.";
  }
}

async function writeGuideToDestination(guide: Guide): Promise<string> {
  const yaml = stringifyGuideYaml(guide);
  if (repoFolder) return writeGuideYaml(repoFolder, guide, yaml);
  if (repoApiBase) return writeGuideToApi(repoApiBase, guide, yaml);
  throw new Error("No repo folder is connected.");
}

export interface PersistGuideResult {
  writtenPath: string | null;
  notice: string;
}

/**
 * Saves a guide in the browser library and, when a repo folder or local file
 * API is connected, also writes `guides/releases/<release>/<id>.yaml`.
 */
export async function persistGuide(guide: Guide): Promise<PersistGuideResult> {
  saveLocalGuide(guide);
  if (!hasRepoDestination()) {
    const path = guideRepoPathFor(guide);
    return {
      writtenPath: null,
      notice: `Saved "${guide.title}" to your browser library. Connect a repo folder to write ${path}.`,
    };
  }
  try {
    const writtenPath = await writeGuideToDestination(guide);
    return {
      writtenPath,
      notice: `Saved "${guide.title}" to ${writtenPath} and the browser library.`,
    };
  } catch (error) {
    const path = guideRepoPathFor(guide);
    return {
      writtenPath: null,
      notice: `Saved "${guide.title}" to the browser library, but could not write ${path}: ${
        error instanceof Error ? error.message : "file write failed"
      }.`,
    };
  }
}

export async function createReleaseInRepo(release: string): Promise<void> {
  if (repoFolder) {
    await repoFolder.getDirectoryHandle(release, { create: true });
    return;
  }
  if (repoApiBase) {
    await createReleaseInApi(repoApiBase, release);
  }
}

export async function renameReleaseInRepo(oldRelease: string, newRelease: string): Promise<void> {
  if (repoApiBase) {
    await renameReleaseInApi(repoApiBase, oldRelease, newRelease);
  }
  // The File System Access API cannot rename a directory in place. The
  // dev-server fallback in guide-admin handles local repo-folder renames.
}

export async function removeReleaseFromRepo(release: string): Promise<void> {
  if (repoFolder) await removeReleaseFolder(repoFolder, release);
  if (repoApiBase) await removeReleaseFromApi(repoApiBase, release);
}

export async function removeGuideFromRepo(release: string, guideId: string): Promise<void> {
  if (repoFolder) await removeGuideYaml(repoFolder, release, guideId);
  if (repoApiBase) await removeGuideFromApi(repoApiBase, release, guideId);
}

export async function getEvidenceApiBaseUrl(): Promise<string | null> {
  if (repoApiBase) return repoApiBase;
  if (getViewerRuntime().embedded && isLocalHostname(window.location.hostname)) {
    const detected = await detectRepoApi();
    if (detected) {
      repoApiBase = detected;
      setRepoApiPreference(true);
      notifyRepoStatus();
      return detected;
    }
  }
  return null;
}

function evidenceKey(run: Pick<EvidenceRun, "release" | "guideId" | "id">): string {
  return `${run.release}::${run.guideId}::${run.id}`;
}

async function writeEvidenceRunToDestination(
  run: EvidenceRun,
): Promise<{ path: string; destination: "folder" | "api" }> {
  let folderError: unknown = null;
  if (repoRoot) {
    try {
      return { path: await writeEvidenceRunJson(repoRoot, run), destination: "folder" };
    } catch (error) {
      folderError = error;
    }
  }

  let apiBase = repoApiBase;
  if (!apiBase && getViewerRuntime().embedded && isLocalHostname(window.location.hostname)) {
    const detected = await detectRepoApi();
    if (detected) {
      apiBase = detected;
      repoApiBase = detected;
      setRepoApiPreference(true);
      notifyRepoStatus();
    }
  }
  if (apiBase) {
    return { path: await saveEvidenceRunToApi(apiBase, run), destination: "api" };
  }
  throw folderError instanceof Error
    ? folderError
    : new Error("No repo folder or local 4lothru API is connected.");
}

export interface PersistEvidenceResult {
  writtenPath: string | null;
  notice: string;
}

/**
 * Saves a completed evidence run to `evidence/<release>/<guideId>/<runId>.json`
 * using the connected repo folder or local `4lothru api` server.
 */
export async function persistEvidenceRun(
  run: EvidenceRun,
  options: { force?: boolean } = {},
): Promise<PersistEvidenceResult> {
  if (run.status === "running") return { writtenPath: null, notice: "" };
  const key = evidenceKey(run);
  if (!options.force && syncedEvidenceIds.has(key)) {
    return { writtenPath: null, notice: "" };
  }
  try {
    const result = await writeEvidenceRunToDestination(run);
    syncedEvidenceIds.add(key);
    return {
      writtenPath: result.path,
      notice: `Evidence saved to ${result.path}.`,
    };
  } catch {
    return {
      writtenPath: null,
      notice:
        "Evidence is stored in this browser (IndexedDB). To write it under evidence/<release>/<guideId>/<runId>.json, connect a repo folder or keep `npx 4lothru api` running.",
    };
  }
}

/** Backfills completed browser-local runs into the repo evidence folder. */
export async function syncEvidenceRunsToRepo(runs: EvidenceRun[]): Promise<string[]> {
  const written: string[] = [];
  for (const run of runs) {
    if (run.status === "running") continue;
    const key = evidenceKey(run);
    if (syncedEvidenceIds.has(key)) continue;
    try {
      const result = await writeEvidenceRunToDestination(run);
      syncedEvidenceIds.add(key);
      written.push(result.path);
    } catch {
      // No destination is connected yet; leave runs browser-local for later.
      break;
    }
  }
  return written;
}

export async function removeEvidenceRunFromRepo(run: EvidenceRun): Promise<void> {
  if (repoRoot) await removeEvidenceRunJson(repoRoot, run);
  let apiBase = repoApiBase;
  if (!apiBase && getViewerRuntime().embedded && isLocalHostname(window.location.hostname)) {
    const detected = await detectRepoApi();
    if (detected) {
      apiBase = detected;
      repoApiBase = detected;
    }
  }
  if (apiBase) await removeEvidenceRunFromApi(apiBase, run);
  syncedEvidenceIds.delete(evidenceKey(run));
}

export function evidenceRunRepoPath(run: Pick<EvidenceRun, "release" | "guideId" | "id">): string {
  return evidenceRepoPath(run);
}

export function useRepoStatus(): RepoStatus {
  const [status, setStatus] = useState<RepoStatus>(() => getRepoStatus());
  useEffect(() => {
    const unsubscribe = subscribeRepoStatus(setStatus);
    void initializeRepoConnection();
    return unsubscribe;
  }, []);
  return status;
}
