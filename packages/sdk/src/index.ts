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
import {
  loadRecordingSession,
  startRecordingSession,
  type RecordingSessionOptions,
} from "./recording-session.js";
import { RunReporter } from "./run-reporter.js";
import { isViewerRoute, mountViewer } from "./viewer.js";
import type { GuideTicket } from "../../guide-schema/src/index.js";

export type { TrailHandle } from "./engine.js";
export type { Guide, GuideStep, GuideTicket, Target, EvidenceRun, EvidenceStep } from "../../guide-schema/src/index.js";
export type { RecorderOptions, Recording, RecordingHandle } from "./recorder.js";
export type { RecordingSessionOptions, RecordingSessionHandle } from "./recording-session.js";
export { startRecording, startRecordingSession };
export {
  deleteEvidenceRun,
  getEvidenceRun,
  listEvidenceRuns,
  saveEvidenceRun,
} from "./evidence-store.js";

export interface TrailInitOptions {
  /** Explicit URL to a guide document (JSON or YAML, including data: URLs). Overrides URL-based auto-detection. */
  guideUrl?: string;
  /** Base path used to resolve `?trail=&release=` query params. Defaults to "/guides". */
  guideBaseUrl?: string;
  /** Viewer URL used to return to the evidence page after exiting and receive screenshots. */
  runViewerUrl?: string;
  /** Capture per-step evidence screenshots. Defaults to true; pass false to disable. */
  evidence?: boolean;
  /**
   * Resume the last active guide when the URL no longer has `?trail=&release=`,
   * e.g. after an OAuth/SSO login redirect dropped the query string. Defaults
   * to `true`; set to `false` to only start guides explicitly requested by URL.
   */
  resume?: boolean;
  /**
   * Path that renders the built-in guide catalog for the current environment.
   * Defaults to "/4lothru". Set to `false` to disable the catalog route.
   */
  viewerPath?: string | false;
}

interface ResolvedGuideRequest {
  url: string;
  guideId: string;
  release: string;
}

function viewerOriginOf(viewerUrl: string | undefined): string | undefined {
  if (!viewerUrl) return undefined;
  try {
    return new URL(viewerUrl, window.location.origin).origin;
  } catch {
    return undefined;
  }
}

function recordingOptionsFromParams(params: URLSearchParams): RecordingSessionOptions {
  const ticketId = params.get("recordTicketId")?.trim() || undefined;
  const ticketUrl = params.get("recordTicketUrl")?.trim() || undefined;
  const ticketLabel = params.get("recordTicketLabel")?.trim() || undefined;
  const ticket: GuideTicket | undefined =
    ticketId || ticketUrl
      ? {
          ...(ticketId ? { id: ticketId } : {}),
          ...(ticketUrl ? { url: ticketUrl } : {}),
          ...(ticketLabel ? { label: ticketLabel } : {}),
        }
      : undefined;
  const viewerParam = params.get("viewer");
  const viewerOrigin = viewerOriginOf(
    viewerParam ?? (window.location.hostname === "localhost" ? "http://localhost:5173" : undefined),
  );

  return {
    id: params.get("recordId")?.trim() || "RECORDED-GUIDE",
    title: params.get("recordTitle")?.trim() || "Recorded guide",
    application: params.get("recordApplication")?.trim() || "my-app",
    release: params.get("recordRelease")?.trim() || "recorded",
    feature: params.get("recordFeature")?.trim() || undefined,
    ticket,
    startUrl:
      params.get("recordStart")?.trim() ||
      `${window.location.origin}${window.location.pathname}${window.location.search.replace(/([?&])record=1(&|$)/, "$1").replace(/[?&]$/, "")}`,
    viewerOrigin,
    startPaused: params.get("recordReady") === "1",
  };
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
 * Entry point installed inside the application under test. No-ops unless a
 * guide has actually been requested via `options.guideUrl`, the
 * `?trail=&release=` (or `?guide=`) query params, or a previously active guide
 * that is still being resumed.
 */
async function init(options: TrailInitOptions = {}): Promise<TrailHandle | null> {
  if (isViewerRoute(window.location.pathname, options.viewerPath)) {
    mountViewer({ guideBaseUrl: options.guideBaseUrl });
    return null;
  }

  const initParams = new URLSearchParams(window.location.search);
  const recordRequested = initParams.get("record") === "1";
  const hasGuideRequest = Boolean(options.guideUrl || initParams.get("trail") || initParams.get("guide"));
  if (recordRequested || !hasGuideRequest) {
    const saved = loadRecordingSession();
    if (recordRequested) {
      startRecordingSession(
        saved && (!initParams.get("recordId") || saved.options.id === initParams.get("recordId"))
          ? saved.options
          : recordingOptionsFromParams(initParams),
        saved && (!initParams.get("recordId") || saved.options.id === initParams.get("recordId"))
          ? saved.recording
          : undefined,
      );
      return null;
    }
    if (saved) {
      startRecordingSession(saved.options, saved.recording);
      return null;
    }
  }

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

  const guide = result.guide;
  const checkpoint = loadCheckpoint(request.release, guide.id);
  const checkpointIndex = resolveCheckpointIndex(guide, checkpoint);
  if (checkpoint && checkpointIndex === null) clearCheckpoint();
  // A manual refresh can leave the app in a different UI state than the saved
  // step expects, so prefer the nearest earlier step that is still on screen.
  const startIndex = checkpoint ? resolveResumeIndex(guide, checkpointIndex ?? 0) : 0;
  const params = new URLSearchParams(window.location.search);
  const runViewerUrl = options.runViewerUrl ?? params.get("viewer") ?? undefined;
  const { viewerUrl } = resolveRunTargets({
    ...options,
    runViewerUrl,
    hostname: window.location.hostname,
  });

  const recordingEnabled = params.get("recording") === "1";
  const evidenceEnabled = options.evidence ?? params.get("evidence") !== "0";
  const ticketOverride = params.get("ticket") ?? params.get("ticketUrl");
  const ticket = ticketOverride
    ? { ...(guide.ticket ?? {}), url: ticketOverride }
    : guide.ticket;

  const reporter = new RunReporter({
    guideId: guide.id,
    release: request.release,
    totalSteps: guide.steps.length,
    recordingEnabled,
    evidenceEnabled,
    application: guide.application,
    title: guide.title,
    feature: guide.feature ?? guide.id,
    ticket,
    viewerOrigin: viewerOriginOf(viewerUrl),
  });

  return new TrailEngine({
    guide,
    release: request.release,
    startIndex,
    reporter,
    recordingEnabled,
    runViewerUrl: viewerUrl,
  });
}

export const Trail = { init, startRecording };
