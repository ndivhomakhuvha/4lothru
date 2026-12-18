import type { GuideTicket } from "../../guide-schema/src/index.js";
import { startRecording, type Recording, type RecordingHandle } from "./recorder.js";

export interface RecordingSessionOptions {
  id: string;
  title: string;
  application: string;
  release: string;
  feature?: string;
  ticket?: GuideTicket;
  startUrl?: string;
  viewerOrigin?: string;
  ignoreSelector?: string;
  /** Start paused/ready so login or navigation work happens before recording. */
  startPaused?: boolean;
}

interface PersistedRecordingSession {
  options: RecordingSessionOptions;
  recording: Recording;
}

export interface RecordingSessionHandle {
  /** Stop recording and notify the viewer (or download YAML when standalone). */
  stop: () => Recording;
  readonly recordingHandle: RecordingHandle;
}

type RecorderState = "recording" | "paused" | "stopped";

const SESSION_KEY = "trail:recording-session";
const STYLE_ID = "trail-recorder-styles";

const STYLES = `
.tg-recorder-bar {
  position: fixed;
  left: 20px;
  bottom: 20px;
  z-index: 2147483647;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  max-width: calc(100vw - 40px);
  padding: 10px 14px;
  background: #12131a;
  color: #f4f5f7;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 12px;
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.45);
  font: 13px/1.35 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  pointer-events: auto;
}
.tg-recorder-dot { color: #ff6b6b; font-size: 11px; }
.tg-recorder-bar-paused .tg-recorder-dot { color: #ffc457; }
.tg-recorder-title { font-weight: 700; max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tg-recorder-count { color: #9aa1b5; white-space: nowrap; }
.tg-recorder-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.tg-recorder-btn {
  appearance: none;
  border: 1px solid rgba(255, 255, 255, 0.18);
  background: rgba(255, 255, 255, 0.06);
  color: #f4f5f7;
  padding: 7px 11px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}
.tg-recorder-btn:hover { background: rgba(255, 255, 255, 0.14); }
.tg-recorder-btn-primary { background: #4f7cff; border-color: #4f7cff; }
.tg-recorder-btn-primary:hover { background: #3f6ce0; }
.tg-recorder-bar-done { color: #42d392; font-weight: 600; }
`;

function injectStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = STYLES;
  document.head.appendChild(style);
}

function snapshot(recording: Recording): Recording {
  return JSON.parse(JSON.stringify(recording)) as Recording;
}

function safeSessionStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function loadRecordingSession(): PersistedRecordingSession | null {
  const storage = safeSessionStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedRecordingSession>;
    if (
      !parsed.options ||
      typeof parsed.options.id !== "string" ||
      !parsed.recording ||
      typeof parsed.recording.id !== "string" ||
      !Array.isArray(parsed.recording.steps)
    ) {
      storage.removeItem(SESSION_KEY);
      return null;
    }
    return parsed as PersistedRecordingSession;
  } catch {
    clearRecordingSession();
    return null;
  }
}

export function clearRecordingSession(): void {
  const storage = safeSessionStorage();
  if (!storage) return;
  try {
    storage.removeItem(SESSION_KEY);
  } catch {
    // Ignore.
  }
}

function persistRecordingSession(options: RecordingSessionOptions, recording: Recording): void {
  const storage = safeSessionStorage();
  if (!storage) return;
  try {
    const value: PersistedRecordingSession = {
      options: {
        id: options.id,
        title: options.title,
        application: options.application,
        release: options.release,
        ...(options.feature ? { feature: options.feature } : {}),
        ...(options.ticket ? { ticket: options.ticket } : {}),
        ...(options.startUrl ? { startUrl: options.startUrl } : {}),
        ...(options.viewerOrigin ? { viewerOrigin: options.viewerOrigin } : {}),
        ...(options.ignoreSelector ? { ignoreSelector: options.ignoreSelector } : {}),
        ...(options.startPaused ? { startPaused: true } : {}),
      },
      recording: snapshot(recording),
    };
    storage.setItem(SESSION_KEY, JSON.stringify(value));
  } catch {
    // Storage can be full/disabled; recording still works for this page.
  }
}

function postRecording(state: RecorderState, recording: Recording, viewerOrigin?: string): void {
  if (typeof window === "undefined") return;
  const message = { type: "4lothru:recording", state, recording: snapshot(recording) };
  const targetOrigin = viewerOrigin ?? "*";
  try {
    if (window.opener && window.opener !== window) window.opener.postMessage(message, targetOrigin);
    if (window.parent && window.parent !== window) window.parent.postMessage(message, targetOrigin);
  } catch {
    // Cross-origin messaging can fail; the viewer also saves on popup close.
  }
}

function cleanCurrentUrl(): string {
  try {
    const url = new URL(window.location.href);
    for (const key of [
      "record",
      "recordId",
      "recordTitle",
      "recordApplication",
      "recordRelease",
      "recordFeature",
      "recordTicketId",
      "recordTicketUrl",
      "recordTicketLabel",
      "recordStart",
      "recordReady",
      "viewer",
    ]) {
      url.searchParams.delete(key);
    }
    return url.toString();
  } catch {
    return window.location.href;
  }
}

/**
 * Starts the built-in in-app recorder session used by the viewer's "Record a
 * guide" flow. Adds a floating recorder bar with pause/resume, undo, download,
 * and stop controls; streams live steps to the viewer via postMessage; and
 * persists the draft in sessionStorage across reloads/navigations.
 */
export function startRecordingSession(
  options: RecordingSessionOptions,
  initialRecording?: Recording,
): RecordingSessionHandle {
  injectStyles();
  let finished = false;
  let handle: RecordingHandle;
  const optionsState: RecordingSessionOptions = { ...options };
  let startedOnce = !optionsState.startPaused;

  let toolbar: HTMLDivElement | null = document.querySelector<HTMLDivElement>(".tg-recorder-bar");
  if (toolbar) toolbar.remove();

  toolbar = document.createElement("div");
  toolbar.className = "tg-recorder-bar";
  toolbar.setAttribute("data-trail-recorder-ignore", "");
  toolbar.innerHTML = `
    <span class="tg-recorder-dot"></span>
    <strong class="tg-recorder-title"></strong>
    <span class="tg-recorder-count"></span>
    <span class="tg-recorder-actions">
      <button type="button" class="tg-recorder-btn tg-recorder-toggle" data-trail-recorder-ignore></button>
      <button type="button" class="tg-recorder-btn tg-recorder-undo" data-trail-recorder-ignore>Undo last</button>
      <button type="button" class="tg-recorder-btn tg-recorder-download" data-trail-recorder-ignore>Download YAML</button>
      <button type="button" class="tg-recorder-btn tg-recorder-btn-primary tg-recorder-stop" data-trail-recorder-ignore>Stop &amp; save</button>
    </span>
  `;
  toolbar.querySelector(".tg-recorder-title")!.textContent = options.title;
  const mountToolbar = (): void => {
    if (!toolbar || toolbar.isConnected) return;
    const parent = document.body ?? document.documentElement;
    parent?.appendChild(toolbar);
  };
  if (document.body) mountToolbar();
  else document.addEventListener("DOMContentLoaded", mountToolbar, { once: true });

  const broadcast = (state: RecorderState, recording = handle.recording): void => {
    postRecording(state, recording, options.viewerOrigin);
  };

  const setStartUrlToCurrentPage = (): void => {
    handle.recording.start.url = cleanCurrentUrl();
  };

  const updateToolbar = (): void => {
    if (!toolbar || finished) return;
    const count = handle.recording.steps.length;
    const paused = handle.isPaused();
    toolbar.className = `tg-recorder-bar${paused ? " tg-recorder-bar-paused" : ""}`;
    toolbar.querySelector(".tg-recorder-dot")!.textContent = paused ? "● Paused" : "● Recording";
    toolbar.querySelector(".tg-recorder-count")!.textContent = `${count} ${count === 1 ? "step" : "steps"}`;
    const toggle = toolbar.querySelector<HTMLButtonElement>(".tg-recorder-toggle")!;
    toggle.textContent = paused ? (startedOnce ? "Resume" : "Start recording") : "Pause";
    toolbar.querySelector<HTMLButtonElement>(".tg-recorder-undo")!.disabled = count === 0;
  };

  const startOrResume = (): void => {
    if (finished || !handle.isPaused()) return;
    const firstStart = !startedOnce;
    startedOnce = true;
    optionsState.startPaused = false;
    handle.resume();
    if (firstStart && handle.recording.steps.length === 0) {
      // Capture the feature's real starting page after prerequisite login/setup.
      setStartUrlToCurrentPage();
    }
    persistRecordingSession(optionsState, handle.recording);
    updateToolbar();
    broadcast("recording");
  };

  const pause = (): void => {
    if (finished || handle.isPaused()) return;
    handle.pause();
    persistRecordingSession(optionsState, handle.recording);
    updateToolbar();
    broadcast("paused");
  };

  const finish = (download: boolean): Recording => {
    if (finished) {
      return handle.recording;
    }
    finished = true;
    const recording = handle.stop();
    clearRecordingSession();
    window.removeEventListener("message", onViewerMessage);
    if (download) handle.download();
    // Standalone `?record=1` use has no viewer to save the guide, so keep a YAML file.
    if (!download && (!window.opener || window.opener === window)) {
      handle.download();
    }
    broadcast("stopped", recording);
    if (toolbar) {
      toolbar.className = "tg-recorder-bar tg-recorder-bar-done";
      toolbar.textContent = `${recording.steps.length} step(s) recorded — saved as ${recording.id}. You can close this tab.`;
      toolbar = null;
    }
    return recording;
  };

  const onViewerMessage = (event: MessageEvent): void => {
    if (options.viewerOrigin) {
      try {
        if (event.origin !== new URL(options.viewerOrigin).origin) return;
      } catch {
        // Ignore malformed viewer origins.
      }
    }
    const data = event.data as { type?: unknown } | null;
    if (data?.type === "4lothru:record-start") {
      startOrResume();
    } else if (data?.type === "4lothru:record-pause") {
      pause();
    } else if (data?.type === "4lothru:record-stop") {
      finish(false);
    }
  };

  handle = startRecording({
    id: options.id,
    title: options.title,
    application: options.application,
    release: options.release,
    startUrl: options.startUrl,
    feature: options.feature,
    ticket: options.ticket,
    ignoreSelector: options.ignoreSelector,
    initialRecording,
    startPaused: options.startPaused,
    onChange: (recording) => {
      persistRecordingSession(optionsState, recording);
      updateToolbar();
      broadcast(handle.isPaused() ? "paused" : "recording", recording);
    },
  });

  toolbar.querySelector<HTMLButtonElement>(".tg-recorder-toggle")!.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (handle.isPaused()) startOrResume();
    else pause();
  });
  toolbar.querySelector<HTMLButtonElement>(".tg-recorder-undo")!.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    handle.undoLastStep();
  });
  toolbar.querySelector<HTMLButtonElement>(".tg-recorder-stop")!.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    finish(false);
  });
  toolbar.querySelector<HTMLButtonElement>(".tg-recorder-download")!.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    finish(true);
  });

  window.addEventListener("message", onViewerMessage);
  persistRecordingSession(optionsState, handle.recording);
  updateToolbar();
  broadcast(handle.isPaused() ? "paused" : "recording");

  return {
    stop: () => finish(false),
    recordingHandle: handle,
  };
}
