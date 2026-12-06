import { loadGuide } from "./guide-loader.js";
import { clearCheckpoint, loadCheckpoint } from "./session-storage.js";
import { TrailEngine, type TrailHandle } from "./engine.js";
import { Overlay } from "./overlay.js";
import { resolveCheckpointIndex } from "./state.js";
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
  /** Viewer URL used to open the completed run detail page after exiting. */
  runViewerUrl?: string;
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

  const params = new URLSearchParams(window.location.search);
  const guideId = params.get("trail");
  const release = params.get("release");
  if (!guideId || !release) return null;

  const base = (options.guideBaseUrl ?? "/guides").replace(/\/$/, "");
  return { url: `${base}/releases/${release}/${guideId}.json`, guideId, release };
}

function showStandaloneError(title: string, message: string, detail?: string): void {
  const overlay = new Overlay({
    onNext: () => {},
    onBack: () => {},
    onRetry: () => overlay.destroy(),
    onExit: () => overlay.destroy(),
  });
  overlay.renderError({ title, message, detail, showRetry: false });
}

/**
 * Entry point installed inside the application under test. No-ops (negligible
 * overhead, per spec #34) unless a guide has actually been requested via
 * `options.guideUrl` or the `?trail=&release=` query params.
 */
async function init(options: TrailInitOptions = {}): Promise<TrailHandle | null> {
  const request = resolveGuideRequest(options);
  if (!request) return null;

  const result = await loadGuide(request.url);

  if (!result.success && result.kind === "not-found") {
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
    const detail = result.issues?.map((issue) => `${issue.path}: ${issue.message}`).join(" | ");
    showStandaloneError("Invalid 4lothru Guide", `${request.guideId} failed validation.`, detail);
    return null;
  }

  const checkpoint = loadCheckpoint(request.release, result.guide.id);
  const checkpointIndex = resolveCheckpointIndex(result.guide, checkpoint);
  if (checkpoint && checkpointIndex === null) clearCheckpoint();
  const startIndex = checkpointIndex ?? 0;
  const params = new URLSearchParams(window.location.search);
  const reporter = new RunReporter({
    apiUrl: (options.runApiUrl ?? "/api").replace(/\/$/, ""),
    guideId: result.guide.id,
    release: request.release,
    totalSteps: result.guide.steps.length,
    recordingEnabled: params.get("recording") === "1",
  });

  return new TrailEngine({
    guide: result.guide,
    release: request.release,
    startIndex,
    reporter,
    recordingEnabled: params.get("recording") === "1",
    runViewerUrl: options.runViewerUrl ?? (window.location.hostname === "localhost" ? "http://localhost:5173" : undefined),
  });
}

export const Trail = { init, startRecording };
