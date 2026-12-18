export interface RunTargetsOptions {
  runViewerUrl?: string;
  /** Current hostname; the viewer defaults to localhost:5173 in local dev. */
  hostname?: string;
}

/**
 * Resolves the viewer origin used to return to the guide/evidence page and to
 * deliver evidence screenshots via postMessage. No API endpoint is involved.
 */
export function resolveRunTargets(options: RunTargetsOptions): { viewerUrl?: string } {
  const viewerUrl =
    options.runViewerUrl ?? (options.hostname === "localhost" ? "http://localhost:5173" : undefined);
  return { viewerUrl };
}
