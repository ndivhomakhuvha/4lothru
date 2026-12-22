import { useEffect, useState } from "react";
import { stringifyGuideYaml, type Guide } from "@4lothru/guide-schema";
import { loadLocalGuides, saveLocalGuide } from "./library";
import {
  createReleaseInApi,
  detectRepoApi,
  guideRepoPath,
  loadRepoFolderHandle,
  pickRepoFolder,
  removeGuideFromApi,
  removeGuideYaml,
  removeReleaseFolder,
  removeReleaseFromApi,
  renameReleaseInApi,
  saveRepoFolderHandle,
  supportsRepoFolderPicker,
  writeGuideToApi,
  writeGuideYaml,
  type DirectoryHandleLike,
} from "./repo-files";

const REPO_API_PREFERENCE_KEY = "4lothru:repo-api";

export type RepoDestinationKind = "folder" | "api" | null;

export interface RepoStatus {
  connected: boolean;
  kind: RepoDestinationKind;
}

let repoFolder: DirectoryHandleLike | null = null;
let repoApiBase: string | null = null;
let initialized = false;
let initPromise: Promise<void> | null = null;
let statusRevision = 0;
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
  repoApiBase = null;
  initialized = false;
  initPromise = null;
  statusRevision = 0;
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

    const handle = await pickRepoFolder();
    await saveRepoFolderHandle(handle);
    repoFolder = handle;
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

export function useRepoStatus(): RepoStatus {
  const [status, setStatus] = useState<RepoStatus>(() => getRepoStatus());
  useEffect(() => {
    const unsubscribe = subscribeRepoStatus(setStatus);
    void initializeRepoConnection();
    return unsubscribe;
  }, []);
  return status;
}
