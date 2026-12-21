import { getLocalGuide, removeLocalGuide, removeLocalRelease, renameLocalRelease } from "./library";

function guideUrl(release: string, guideId: string): string {
  return `/guides/releases/${encodeURIComponent(release)}/${encodeURIComponent(guideId)}.json`;
}

function releaseUrl(release: string): string {
  return `/guides/releases/${encodeURIComponent(release)}`;
}

function normalizeReleaseName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("Release name is required.");
  if (trimmed === "." || trimmed === ".." || /[\\/\0]/.test(trimmed)) {
    throw new Error("Release name must be a single path segment without slashes.");
  }
  return trimmed;
}

/** Lists release folders available on the local viewer server (including empty ones). */
export async function listCatalogReleases(): Promise<string[]> {
  try {
    const response = await fetch("/__4lothru/releases");
    if (!response.ok) return [];
    const body = (await response.json()) as { releases?: unknown };
    return Array.isArray(body.releases)
      ? body.releases.filter((name): name is string => typeof name === "string")
      : [];
  } catch {
    return [];
  }
}

/** Creates a release folder in the local guides directory. */
export async function createRelease(name: string): Promise<string> {
  const release = normalizeReleaseName(name);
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
  return release;
}

/** Deletes a release from the browser library and, when requested, from the catalog's guides folder. */
export async function deleteRelease(
  release: string,
  options: { deleteCatalog: boolean },
): Promise<void> {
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

/** Removes a locally imported guide, or deletes a catalog guide's YAML file via the viewer server. */
export async function deleteGuide(release: string, guideId: string): Promise<void> {
  if (getLocalGuide(release, guideId)) {
    removeLocalGuide(release, guideId);
    return;
  }

  let response: Response;
  try {
    response = await fetch(guideUrl(release, guideId), { method: "DELETE" });
  } catch {
    throw new Error("Could not reach the local viewer server. Keep the viewer running to delete catalog guides.");
  }

  if (response.ok) return;
  const detail = await errorDetail(response);
  if (response.status === 404) {
    // A static server may answer 404 because it does not support guide deletion.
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
  const trimmed = normalizeReleaseName(newRelease);
  if (trimmed === oldRelease) return;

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
}
