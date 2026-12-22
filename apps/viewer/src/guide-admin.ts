import {
  addLocalRelease,
  getLocalGuide,
  hideLocalGuide,
  hideLocalRelease,
  loadHiddenReleases,
  loadLocalReleases,
  normalizeReleaseName,
  removeLocalGuide,
  removeLocalRelease,
  renameLocalRelease,
  unhideLocalRelease,
} from "./library";
import {
  createReleaseInRepo,
  removeGuideFromRepo,
  removeReleaseFromRepo,
  renameReleaseInRepo,
} from "./repo";
import { getViewerRuntime, guideResourceUrl, setViewerNotice } from "./runtime";

function guideUrl(release: string, guideId: string): string {
  return guideResourceUrl(release, guideId);
}

function releaseUrl(release: string): string {
  return `/guides/releases/${encodeURIComponent(release)}`;
}

function embedded(): boolean {
  return getViewerRuntime().embedded;
}

function normalizeRelease(name: string): string {
  return normalizeReleaseName(name);
}

async function errorDetail(response: Response): Promise<string | null> {
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === "string" && body.error.trim()) return body.error;
  } catch {
    // Fall back when the response is not the viewer server's JSON error.
  }
  return null;
}

/** Lists release folders available on the local viewer server (including empty ones). */
export async function listCatalogReleases(): Promise<string[]> {
  const hidden = new Set(loadHiddenReleases());
  const names = new Set<string>();
  if (embedded()) {
    for (const name of loadLocalReleases()) names.add(name);
  } else {
    try {
      const response = await fetch("/__4lothru/releases");
      if (response.ok) {
        const body = (await response.json()) as { releases?: unknown };
        if (Array.isArray(body.releases)) {
          for (const name of body.releases) {
            if (typeof name === "string") names.add(name);
          }
        }
      }
    } catch {
      // The home screen still groups releases from the guide catalog.
    }
  }
  return [...names].filter((name) => !hidden.has(name)).sort((a, b) => b.localeCompare(a));
}

/** Creates a release folder in the local guides directory. */
export async function createRelease(name: string): Promise<string> {
  const release = normalizeRelease(name);
  if (embedded()) {
    addLocalRelease(release);
    unhideLocalRelease(release);
    let warning = "";
    try {
      await createReleaseInRepo(release);
      // Try the dev-server middleware too when the app is served by pnpm dev.
      await fetch("/guides/releases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ release }),
      }).catch(() => undefined);
    } catch (cause) {
      warning = `Release "${release}" added in the viewer, but could not create the folder: ${
        cause instanceof Error ? cause.message : "API request failed"
      }`;
    }
    setViewerNotice(warning || `Release "${release}" ready in guides/releases/${release}.`);
    return release;
  }

  let response: Response;
  try {
    response = await fetch("/guides/releases", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ release }),
    });
  } catch {
    throw new Error("Could not reach the local viewer server. Keep the viewer running to create releases.");
  }
  if (!response.ok) {
    throw new Error((await errorDetail(response)) ?? `Could not create release (${response.status}).`);
  }
  addLocalRelease(release);
  return release;
}

/** Deletes a release from the browser library and, when requested, from the catalog's guides folder. */
export async function deleteRelease(
  release: string,
  options: { deleteCatalog: boolean },
): Promise<void> {
  if (embedded()) {
    removeLocalRelease(release);
    hideLocalRelease(release);
    await removeReleaseFromRepo(release).catch(() => undefined);
    await fetch(releaseUrl(release), { method: "DELETE" }).catch(() => undefined);
    setViewerNotice(`Deleted release "${release}" from the viewer.`);
    return;
  }

  if (options.deleteCatalog) {
    let response: Response;
    try {
      response = await fetch(releaseUrl(release), { method: "DELETE" });
    } catch {
      throw new Error("Could not reach the local viewer server. Keep the viewer running to delete catalog releases.");
    }
    if (!response.ok) {
      const detail = await errorDetail(response);
      if (!(response.status === 404 && detail && /release not found/i.test(detail))) {
        if (response.status === 404 && !detail) {
          throw new Error(
            "Deleting catalog releases requires the local viewer server. Built/static catalogs are read-only.",
          );
        }
        throw new Error(detail ?? `Could not delete release (${response.status}).`);
      }
    }
  }
  removeLocalRelease(release);
  await removeReleaseFromRepo(release).catch(() => undefined);
}

/** Removes a locally imported guide, or deletes a catalog guide's YAML file via the viewer server. */
export async function deleteGuide(release: string, guideId: string): Promise<void> {
  if (embedded()) {
    if (getLocalGuide(release, guideId)) removeLocalGuide(release, guideId);
    else hideLocalGuide(release, guideId);
    await removeGuideFromRepo(release, guideId).catch(() => undefined);
    await fetch(guideUrl(release, guideId), { method: "DELETE" }).catch(() => undefined);
    setViewerNotice(`Deleted guide "${guideId}" from the viewer.`);
    return;
  }

  if (getLocalGuide(release, guideId)) {
    removeLocalGuide(release, guideId);
    await removeGuideFromRepo(release, guideId).catch(() => undefined);
    return;
  }

  let response: Response;
  try {
    response = await fetch(guideUrl(release, guideId), { method: "DELETE" });
  } catch {
    throw new Error("Could not reach the local viewer server. Keep the viewer running to delete catalog guides.");
  }

  if (response.ok) {
    await removeGuideFromRepo(release, guideId).catch(() => undefined);
    return;
  }
  const detail = await errorDetail(response);
  if (response.status === 404) {
    if (detail && /guide not found/i.test(detail)) return;
    throw new Error(
      "Deleting catalog guides requires the local viewer server. Downloaded/built guides are read-only.",
    );
  }
  throw new Error(detail ?? `Could not delete guide (${response.status}).`);
}

/**
 * Renames a release in the browser library and, when requested, in the
 * catalog's YAML files through the viewer server.
 */
export async function renameRelease(
  oldRelease: string,
  newRelease: string,
  options: { renameCatalog: boolean },
): Promise<void> {
  const trimmed = normalizeRelease(newRelease);
  if (trimmed === oldRelease) return;

  if (embedded()) {
    renameLocalRelease(oldRelease, trimmed);
    unhideLocalRelease(trimmed);
    let warning = "";
    try {
      await renameReleaseInRepo(oldRelease, trimmed);
    } catch (cause) {
      warning = `Renamed in the viewer, but could not rename the folder: ${
        cause instanceof Error ? cause.message : "API request failed"
      }`;
    }
    await fetch(releaseUrl(oldRelease), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ release: trimmed }),
    }).catch(() => undefined);
    setViewerNotice(warning || `Renamed release "${oldRelease}" to "${trimmed}".`);
    return;
  }

  if (options.renameCatalog) {
    let response: Response;
    try {
      response = await fetch(releaseUrl(oldRelease), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ release: trimmed }),
      });
    } catch {
      throw new Error("Could not reach the local viewer server. Keep the viewer running to rename catalog releases.");
    }
    if (!response.ok) {
      throw new Error((await errorDetail(response)) ?? `Could not rename release (${response.status}).`);
    }
  }

  renameLocalRelease(oldRelease, trimmed);
  await renameReleaseInRepo(oldRelease, trimmed).catch(() => undefined);
}
