export interface RunTargetsOptions {
  runApiUrl?: string;
  runViewerUrl?: string;
  /** Current hostname; the viewer defaults to localhost:5173 in local dev. */
  hostname?: string;
}

/**
 * Resolves where run history is written and where the tester is sent after
 * exiting. Run history belongs to the viewer, whose `/api` is routed to the run
 * service, so it is a better default than the application's own `/api` (which
 * usually belongs to the app backend).
 */
export function resolveRunTargets(options: RunTargetsOptions): { apiUrl: string; viewerUrl?: string } {
  const viewerUrl =
    options.runViewerUrl ?? (options.hostname === "localhost" ? "http://localhost:5173" : undefined);
  const apiUrl = (
    options.runApiUrl ?? (viewerUrl ? `${viewerUrl.replace(/\/$/, "")}/api` : "/api")
  ).replace(/\/$/, "");
  return { apiUrl, viewerUrl };
}
