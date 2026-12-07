import { loadGuide } from "./guide-loader.js";
import {
  clearActiveGuide,
  clearCheckpoint,
  loadActiveGuide,
  loadCheckpoint,
  saveActiveGuide,
} from "./session-storage.js";
import { TrailEngine, type TrailHandle } from "./engine.js";
import { Overlay } from "./overlay.js";
import { resolveCheckpointIndex, resolveResumeIndex } from "./state.js";
import { resolveRunTargets } from "./run-config.js";
import { startRecording } from "./recorder.js";
import { RunReporter } from "./run-reporter.js";

export type { TrailHandle } from "./engine.js";
export type { Guide, GuideStep, Target } from "../../guide-schema/src/index.js";
export type { RecorderOptions, Recording, RecordingHandle } from "./recorder.js";
export { startRecording };

export interface TrailInitOptions {
  /** Explicit URL to a guide document (JSON or YAML). Overrides URL-based auto-detection. */
  guideUrl?: string;
  /** Base path used to resolve `?trail=&release=` query params. Defaults to "/guides". */
  guideBaseUrl?: string;
  /** API base URL used for run history. Defaults to "/api". */
  runApiUrl?: string;
  /** Workspace API key used when the run history API requires auth. */
  runApiKey?: string;
  /** Viewer URL used to open the completed run detail page after exiting. */
  runViewerUrl?: string;
  /**
   * Resume the last active guide when the URL no longer has `?trail=&release=`,
   * e.g. after an OAuth/SSO login redirect dropped the query string. Defaults
   * to `true`; set to `false` to only start guides explicitly requested by URL.
   */
  resume?: boolean;
}

interface ResolvedGuideRequest {
  url: string;
  guideId: string;
  release: string;
}

export function resolveGuideRequest(options: TrailInitOptions): ResolvedGuideRequest | null {
  if (options.guideUrl) {
    const params = new URLSearchParams(new URL(options.guideUrl, window.location.href).search);
    return {
      url: options.guideUrl,
      guideId: params.get("trail") ?? "unknown",
      release: params.get("release") ?? "unknown",
    };
  }

  const base = (options.guideBaseUrl ?? "/guides").replace(/\/$/, "");
  const params = new URLSearchParams(window.location.search);
  const guideId = params.get("trail");
  const release = params.get("release");
  const hostedGuideUrl = params.get("guide");
  if (hostedGuideUrl) {
    return { url: hostedGuideUrl, guideId: guideId ?? "unknown", release: release ?? "unknown" };
  }
  if (guideId && release) return { url: `${base}/releases/${release}/${guideId}.json`, guideId, release };

  if (options.resume === false) return null;

  // Login/SSO redirects often return without the query string. Fall back to the
  // guide that was active before the redirect so the tester can keep going.
  const active = loadActiveGuide();
  return active ? { url: active.url, guideId: active.guideId, release: active.release } : null;
}

function showStandaloneError(title: string, message: string, detail?: string): void {
  const overlay = new Overlay({
    onNext: () => {},
    onBack: () => {},
    onRetry: () => overlay.destroy(),
    onExit: () => {
      clearActiveGuide();
      overlay.destroy();
    },
  });
  overlay.renderError({ title, message, detail, showRetry: false });
}

/**
 * Entry point installed inside the application under test. No-ops (negligible
 * overhead, per spec #34) unless a guide has actually been requested via
 * `options.guideUrl`, the `?trail=&release=` query params, or a previously
 * active guide that is still being resumed.
 */
async function init(options: TrailInitOptions = {}): Promise<TrailHandle | null> {
  const request = resolveGuideRequest(options);
  if (!request) return null;

  // Persist before fetching: the request itself can be interrupted by a login
  // redirect, and the URL we come back to may have lost `?trail=&release=`.
  if (!options.guideUrl) saveActiveGuide(request);

  const result = await loadGuide(request.url);

  if (!result.success && result.kind === "not-found") {
    clearActiveGuide();
    showStandaloneError("4lothru Guide Not Found", `${request.guideId}\nRelease ${request.release}`);
    return null;
  }

  if (!result.success && result.kind === "network-error") {
    showStandaloneError("Unable to Load 4lothru Guide", "Check your network connection and try again.");
    return null;
  }

  if (!result.success && result.kind === "server-error") {
    showStandaloneError("Unable to Load 4lothru Guide", "The guide server returned an error. Try again later.");
    return null;
  }

  if (!result.success) {
    clearActiveGuide();
    const detail = result.issues?.map((issue) => `${issue.path}: ${issue.message}`).join(" | ");
    showStandaloneError("Invalid 4lothru Guide", `${request.guideId} failed validation.`, detail);
    return null;
  }

  const checkpoint = loadCheckpoint(request.release, result.guide.id);
  const checkpointIndex = resolveCheckpointIndex(result.guide, checkpoint);
  if (checkpoint && checkpointIndex === null) clearCheckpoint();
  // A manual refresh can leave the app in a different UI state than the saved
  // step expects, so prefer the nearest earlier step that is still on screen.
  const startIndex = checkpoint ? resolveResumeIndex(result.guide, checkpointIndex ?? 0) : 0;
  const params = new URLSearchParams(window.location.search);
  const runApiUrl = options.runApiUrl ?? params.get("api") ?? undefined;
  const runViewerUrl = options.runViewerUrl ?? params.get("viewer") ?? undefined;
  const { apiUrl, viewerUrl } = resolveRunTargets({
    ...options,
    runApiUrl,
    runViewerUrl,
    hostname: window.location.hostname,
  });
  const reporter = new RunReporter({
    apiUrl,
    guideId: result.guide.id,
    release: request.release,
    totalSteps: result.guide.steps.length,
    recordingEnabled: params.get("recording") === "1",
    apiKey: options.runApiKey ?? params.get("key") ?? undefined,
  });

  return new TrailEngine({
    guide: result.guide,
    release: request.release,
    startIndex,
    reporter,
    recordingEnabled: params.get("recording") === "1",
    runViewerUrl: viewerUrl,
  });
}

export const Trail = { init, startRecording };
