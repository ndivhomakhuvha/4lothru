import {
  EvidenceRunSchema,
  GuideCatalogSchema,
  GuideSchema,
  parseGuideJson,
  parseGuideYaml,
  stringifyGuideYaml,
  type EvidenceRun,
  type Guide,
  type GuideCatalogEntry,
  type GuideTicket,
  type GuideValidationIssue,
} from "../../guide-schema/src/index.js";
import { deleteEvidenceRun, listEvidenceRuns, saveEvidenceRun } from "./evidence-store.js";
import { loadGuide } from "./guide-loader.js";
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
} from "./viewer-files.js";
import {
  addLocalRelease,
  getLocalGuide,
  guideDataUrl,
  hideLocalGuide,
  hideLocalRelease,
  loadHiddenGuides,
  loadHiddenReleases,
  loadLocalGuides,
  loadLocalReleases,
  loadSettings,
  loadTicketLink,
  localGuideCatalogEntry,
  normalizeReleaseName,
  removeLocalGuide,
  removeLocalRelease,
  renameLocalRelease,
  saveLocalGuide,
  saveSettings,
} from "./viewer-library.js";

const STYLE_ID = "trail-viewer-styles";

const STYLES = `
.tg-viewer-root {
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  background: #0f111a;
  color: #f4f5f7;
  font: 14px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  pointer-events: auto;
}
.tg-viewer-root *, .tg-viewer-root *::before, .tg-viewer-root *::after { box-sizing: border-box; }
.tg-viewer-root a { color: inherit; }
.tg-viewer-page { width: 100%; max-width: 960px; margin: 0 auto; padding: 48px 24px 64px; }
.tg-viewer-header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 20px; margin-bottom: 28px; }
.tg-viewer-eyebrow { margin: 0 0 8px; color: #7f9cff; font-size: 12px; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; }
.tg-viewer-title { margin: 0 0 10px; font-size: 32px; line-height: 1.15; }
.tg-viewer-hint { margin: 0; color: #9aa1b5; font-size: 14px; }
.tg-viewer-root code { padding: 2px 6px; border-radius: 4px; background: rgba(255, 255, 255, 0.08); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
.tg-viewer-actions, .tg-viewer-inline-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.tg-viewer-actions { justify-content: flex-end; }
.tg-viewer-release { margin-top: 18px; }
.tg-viewer-release-card { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 18px; padding: 20px 24px; background: #171a26; border: 1px solid #252a3b; border-radius: 12px; }
.tg-viewer-release-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px; }
.tg-viewer-release-title { display: flex; align-items: baseline; gap: 10px; margin: 0; font-size: 18px; }
.tg-viewer-release-count { color: #9aa1b5; font-size: 12px; font-weight: 500; }
.tg-viewer-list { display: grid; gap: 12px; }
.tg-viewer-guide { display: flex; align-items: center; justify-content: space-between; gap: 20px; padding: 20px 24px; color: inherit; background: #171a26; border: 1px solid #252a3b; border-radius: 12px; text-decoration: none; }
.tg-viewer-guide:hover, .tg-viewer-guide:focus-visible { border-color: #4f7cff; background: #1d2232; outline: none; }
.tg-viewer-guide-title { margin: 0 0 8px; font-size: 18px; }
.tg-viewer-guide-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0; color: #9aa1b5; font-size: 13px; }
.tg-viewer-guide-action { color: #9aa1b5; font-size: 13px; white-space: nowrap; }
.tg-viewer-guide:hover .tg-viewer-guide-action, .tg-viewer-guide:focus-visible .tg-viewer-guide-action { color: #fff; }
.tg-viewer-badge { display: inline-flex; align-items: center; border-radius: 999px; padding: 2px 8px; font-size: 11px; font-weight: 700; text-transform: capitalize; }
.tg-viewer-badge-superseded { background: rgba(255, 196, 87, 0.16); color: #ffc457; }
.tg-viewer-badge-archived { background: rgba(255, 255, 255, 0.08); color: #9aa1b5; }
.tg-viewer-error { padding: 22px 24px; background: #171a26; border: 1px solid #3a2630; border-radius: 12px; }
.tg-viewer-error h2 { margin: 0 0 8px; color: #ff6b6b; font-size: 18px; }
.tg-viewer-error p { margin: 0 0 10px; color: #d4d7e2; }
.tg-viewer-retry { appearance: none; margin-top: 8px; border: 1px solid #4f7cff; border-radius: 8px; padding: 8px 14px; background: #4f7cff; color: #fff; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
.tg-viewer-retry:hover { background: #3f6ce0; }
.tg-viewer-retry:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
.tg-btn { appearance: none; display: inline-flex; align-items: center; justify-content: center; border: none; border-radius: 10px; padding: 10px 14px; font: inherit; font-size: 13px; font-weight: 700; cursor: pointer; text-decoration: none; }
.tg-btn:disabled { opacity: 0.55; cursor: not-allowed; }
.tg-btn-primary { background: #4f7cff; color: #fff; }
.tg-btn-primary:hover { background: #3f6ce0; }
.tg-btn-secondary { background: #252a3b; color: #f4f5f7; border: 1px solid #3a4258; }
.tg-btn-secondary:hover { background: #30374c; }
.tg-btn-danger { color: #ff8b8b; }
.tg-link-button { appearance: none; border: none; padding: 0; background: transparent; color: #9db4ff; font: inherit; font-size: 13px; font-weight: 700; cursor: pointer; }
.tg-link-button:hover { text-decoration: underline; }
.tg-back-link { display: inline-block; color: #9aa1b5; font-size: 13px; margin-bottom: 20px; text-decoration: none; background: none; border: none; padding: 0; cursor: pointer; font-family: inherit; }
.tg-back-link:hover { color: #fff; }
.tg-settings-toggle { display: flex; align-items: center; gap: 8px; color: #d4d7e2; font-size: 13px; white-space: nowrap; }
.tg-viewer-card { margin: 18px 0; padding: 18px 20px; background: #171a26; border: 1px solid #252a3b; border-radius: 12px; }
.tg-viewer-form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; }
.tg-field { display: grid; gap: 6px; color: #d4d7e2; font-size: 13px; }
.tg-field-wide { grid-column: 1 / -1; }
.tg-field input, .tg-field select, .tg-textarea, .tg-input { width: 100%; padding: 9px 11px; color: #f4f5f7; background: #0f111a; border: 1px solid #2a2f42; border-radius: 8px; font: inherit; font-size: 13px; }
.tg-input { width: auto; min-width: 180px; }
.tg-textarea { min-height: 380px; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 12px; line-height: 1.5; resize: vertical; }
.tg-form-error { margin: 10px 0 0; color: #ff8b8b; font-size: 13px; white-space: pre-wrap; }
.tg-notice { border-radius: 10px; padding: 12px 14px; margin: 14px 0; font-size: 13px; line-height: 1.5; background: rgba(255, 196, 87, 0.1); border: 1px solid rgba(255, 196, 87, 0.35); color: #ffd88a; }
.tg-notice-archived { background: rgba(255, 255, 255, 0.05); border-color: #2a2f42; color: #c4c9d8; }
.tg-meta-list { display: grid; grid-template-columns: auto 1fr; gap: 4px 16px; margin: 20px 0; }
.tg-meta-list dt { color: #9aa1b5; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; }
.tg-meta-list dd { margin: 0; font-weight: 600; }
.tg-guide-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin: 18px 0; }
.tg-run-history { margin: 18px 0; padding: 16px 18px; background: #121521; border: 1px solid #252a3b; border-radius: 10px; }
.tg-run-history h2 { margin: 0 0 10px; font-size: 15px; }
.tg-run-list { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
.tg-run-item { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 12px; background: #0f111a; border: 1px solid #252a3b; border-radius: 8px; font-size: 13px; }
.tg-health-badge { display: inline-flex; align-items: center; border-radius: 999px; padding: 2px 8px; font-size: 11px; font-weight: 700; text-transform: capitalize; }
.tg-health-passed { background: rgba(66, 211, 146, 0.16); color: #42d392; }
.tg-health-failed { background: rgba(255, 107, 107, 0.16); color: #ff8b8b; }
.tg-health-running { background: rgba(127, 156, 255, 0.16); color: #9db4ff; }
.tg-health-none { background: rgba(255, 255, 255, 0.08); color: #9aa1b5; }
.tg-evidence-list { display: grid; gap: 18px; }
.tg-evidence-run { padding: 20px 22px; background: #171a26; border: 1px solid #252a3b; border-radius: 14px; }
.tg-evidence-run header { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.tg-evidence-run h2 { margin: 0 0 6px; font-size: 18px; }
.tg-evidence-run h2 small { color: #9aa1b5; font-size: 12px; font-weight: 500; }
.tg-evidence-steps { display: grid; gap: 12px; }
.tg-evidence-step { padding: 12px; background: #0f111a; border: 1px solid #252a3b; border-radius: 10px; }
.tg-evidence-step img { max-width: 100%; margin-top: 8px; border: 1px solid #252a3b; border-radius: 8px; }
.tg-record-live { margin-top: 20px; padding: 18px 20px; background: #171a26; border: 1px solid #252a3b; border-radius: 12px; }
.tg-record-steps { display: grid; gap: 10px; }
.tg-record-step { padding: 12px; background: #0f111a; border: 1px solid #252a3b; border-radius: 10px; }
.tg-record-step p { margin: 4px 0; }
@media (max-width: 600px) {
  .tg-viewer-page { padding: 28px 16px 48px; }
  .tg-viewer-guide { align-items: flex-start; padding: 16px; }
  .tg-viewer-guide-action { display: none; }
  .tg-viewer-actions { justify-content: flex-start; }
}
`;

function injectStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = STYLES;
  document.head.appendChild(style);
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(text: string, className: string, onClick: () => void): HTMLButtonElement {
  const node = el("button", className, text);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

function normalizeViewerPath(viewerPath: string | false | undefined): string | null {
  if (viewerPath === false) return null;
  const raw = (viewerPath ?? "/4lothru").trim();
  if (!raw) return "/4lothru";
  const withLeading = raw.startsWith("/") ? raw : `/${raw}`;
  return withLeading.replace(/\/+$/, "") || "/";
}

/** Returns true when the current page should render the built-in viewer. */
export function isViewerRoute(pathname: string, viewerPath: string | false | undefined = "/4lothru"): boolean {
  const expected = normalizeViewerPath(viewerPath);
  if (!expected) return false;
  const actual = pathname.replace(/\/+$/, "") || "/";
  return actual === expected;
}

export function normalizeGuideBaseUrl(guideBaseUrl: string | undefined): string {
  const trimmed = guideBaseUrl?.trim();
  if (!trimmed) return "/guides";
  return trimmed.replace(/\/+$/, "") || "/guides";
}

function downloadFile(filename: string, content: string, type: string): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildEvidenceReportHtml(runs: EvidenceRun[]): string {
  const sections = runs
    .map((run) => {
      const steps = run.steps
        .map(
          (step) => `<article style="border:1px solid #d0d5dd;border-radius:10px;padding:14px;margin:12px 0">
<strong>${escapeHtml(step.stepId)}</strong> <span>${escapeHtml(step.status)}</span>
${step.detail ? `<p>${escapeHtml(step.detail)}</p>` : ""}
${step.screenshot ? `<img src="${escapeHtml(step.screenshot)}" alt="${escapeHtml(step.stepId)}" style="max-width:100%;border-radius:8px" />` : ""}
</article>`,
        )
        .join("");
      return `<section style="margin:20px 0"><h2>${escapeHtml(run.title ?? run.guideId)} <small>${escapeHtml(run.release)} / ${escapeHtml(run.guideId)}</small></h2>
<p>${escapeHtml(new Date(run.startedAt).toLocaleString())} · ${escapeHtml(run.status)}</p>${steps}${
        run.completionScreenshot
          ? `<img src="${escapeHtml(run.completionScreenshot)}" alt="Completion" style="max-width:100%;border-radius:8px" />`
          : ""
      }</section>`;
    })
    .join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>4lothru evidence</title></head><body style="font-family:sans-serif;margin:32px"><h1>4lothru evidence</h1>${sections}</body></html>`;
}

export interface ViewerOptions {
  guideBaseUrl?: string;
}

export interface ViewerHandle {
  ready: Promise<void>;
  destroy(): void;
}

interface RecordedTarget {
  testId?: string;
  role?: string;
  name?: string;
  label?: string;
  text?: string;
  selector?: string;
}

interface RecordedStep {
  id: string;
  action: string;
  target?: RecordedTarget;
  value?: string;
  instruction: string;
}

interface RecordingPayload {
  id: string;
  title: string;
  application: string;
  release: string;
  feature?: string;
  ticket?: { id?: string; url?: string; label?: string; system?: string };
  start: { url: string };
  steps: RecordedStep[];
}

interface RecordFormState {
  startUrl: string;
  id: string;
  title: string;
  application: string;
  release: string;
  feature: string;
  ticketId: string;
  ticketUrl: string;
  readyFirst: boolean;
}

interface ActiveRecording {
  popup: Window | null;
  connected: boolean;
  state: "recording" | "paused" | "stopped";
  draft: RecordingPayload | null;
  saved: Guide | null;
  targetOrigin: string;
  timer?: number;
}

interface EditorState {
  release?: string;
  guideId?: string;
  text: string;
  error: string;
  notice: string;
  loading: boolean;
}

type View =
  | { name: "home" }
  | { name: "release"; release: string }
  | { name: "guide"; release: string; guideId: string }
  | { name: "record" }
  | { name: "editor" }
  | { name: "evidence"; release?: string; guideId?: string };

const NEW_GUIDE: Guide = {
  id: "NEW-GUIDE",
  title: "New guide",
  application: "my-app",
  release: "2026.08.26",
  feature: "New feature",
  status: "active",
  start: { url: "http://localhost:3000/" },
  steps: [
    {
      id: "verify",
      action: "verify",
      target: { text: "Ready" },
      instruction: "Verify that the page is ready.",
    },
  ],
};

function targetSummary(target?: RecordedTarget): string {
  if (!target) return "";
  if (target.testId) return `testId: ${target.testId}`;
  if (target.label) return `label: ${target.label}`;
  if (target.role && target.name) return `${target.role}: ${target.name}`;
  if (target.text) return `text: ${target.text}`;
  if (target.selector) return target.selector;
  return "";
}

let activeViewer: ViewerHandle | null = null;

/**
 * Renders the built-in /4lothru viewer at the app's own origin. It combines the
 * environment's deployed guide catalog with the browser-local library so users
 * can create releases, import/record guides, and inspect evidence without a
 * separate viewer server.
 */
export function mountViewer(options: ViewerOptions = {}): ViewerHandle {
  activeViewer?.destroy();
  injectStyles();

  const baseUrl = normalizeGuideBaseUrl(options.guideBaseUrl);
  const catalogUrl = `${baseUrl}/index.json`;
  const previousBodyOverflow = document.body.style.overflow;
  document.body.style.overflow = "hidden";

  const root = el("div", "tg-viewer-root");
  root.id = "trail-viewer-root";
  root.setAttribute("role", "main");
  root.setAttribute("aria-label", "4lothru guide catalog");
  const page = el("div", "tg-viewer-page");
  root.appendChild(page);
  document.body.appendChild(root);

  let destroyed = false;
  let requestId = 0;
  let renderToken = 0;
  let remoteEntries: GuideCatalogEntry[] = [];
  let catalogStatus: "loading" | "ready" | "error" = "loading";
  let catalogError: unknown = null;
  let createReleaseOpen = false;
  let createReleaseError = "";
  let renamingRelease: string | null = null;
  let renameError = "";
  let view: View = { name: "home" };
  let recordForm: RecordFormState | null = null;
  let activeRecording: ActiveRecording | null = null;
  let recordNotice = "";
  let recordError = "";
  let recordConnectionHint = "";
  let editorState: EditorState | null = null;
  let repoFolder: DirectoryHandleLike | null = null;
  let repoApiBase: string | null = null;
  let statusNotice = "";
  const REPO_API_PREFERENCE_KEY = "4lothru:repo-api";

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

  function hasRepoDestination(): boolean {
    return Boolean(repoFolder || repoApiBase);
  }

  function repoPathFor(guide: { release: string; id: string }): string {
    return guideRepoPath(guide.release, guide.id);
  }

  async function writeGuideToDestination(guide: Guide): Promise<string> {
    const yaml = stringifyGuideYaml(guide);
    if (repoFolder) return writeGuideYaml(repoFolder, guide, yaml);
    if (repoApiBase) return writeGuideToApi(repoApiBase, guide, yaml);
    throw new Error("No repo folder is connected.");
  }

  async function connectRepoFolder(): Promise<void> {
    try {
      if (!supportsRepoFolderPicker()) {
        const apiBase = repoApiBase ?? (await detectRepoApi());
        if (!apiBase) {
          statusNotice =
            "This browser cannot write directly to repo folders. Start `npx 4lothru api` in a terminal, then click Connect repo folder again. Alternatively use Download YAML + `npx 4lothru import <file>`.";
          render();
          return;
        }
        repoApiBase = apiBase;
        setRepoApiPreference(true);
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
          statusNotice = `Local 4lothru API connected. Saved ${savedCount} existing guide(s) under guides/releases. New and edited guides are also saved there automatically.`;
          recordNotice = `Saved ${savedCount} existing guide(s) to guides/releases.`;
        } else if (failures.length > 0) {
          statusNotice = `Local 4lothru API connected, but some guides could not be written: ${failures.join("; ")}`;
        } else {
          statusNotice =
            "Local 4lothru API connected. New and edited guides are saved under guides/releases/<release>/<id>.yaml.";
        }
        render();
        return;
      }

      const handle = await pickRepoFolder();
      await saveRepoFolderHandle(handle);
      repoFolder = handle;
      repoApiBase = null;
      setRepoApiPreference(false);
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
        statusNotice = `Repo folder connected. Saved ${savedCount} existing guide(s) under guides/releases. New and edited guides are also saved there automatically.`;
        recordNotice = `Saved ${savedCount} existing guide(s) to guides/releases.`;
      } else if (failures.length > 0) {
        statusNotice = `Repo folder connected, but some guides could not be written: ${failures.join("; ")}`;
      } else {
        statusNotice =
          "Repo folder connected. New and edited guides are saved under guides/releases/<release>/<id>.yaml.";
      }
      render();
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      statusNotice =
        error instanceof Error
          ? error.message
          : "Could not connect a repo folder. Use Download YAML and run `npx 4lothru import <file>`.";
      render();
    }
  }

  function persistGuide(guide: Guide): Promise<string | null> {
    saveLocalGuide(guide);
    if (!hasRepoDestination()) {
      statusNotice = `Saved "${guide.title}" to the browser library. Connect a repo folder to write ${repoPathFor(guide)}.`;
      return Promise.resolve(null);
    }
    return writeGuideToDestination(guide)
      .then((writtenPath) => {
        statusNotice = `Saved "${guide.title}" to ${writtenPath} and the browser library.`;
        return writtenPath;
      })
      .catch((error: unknown) => {
        statusNotice = `Saved "${guide.title}" to the browser library, but could not write ${repoPathFor(
          guide,
        )}: ${error instanceof Error ? error.message : "file write failed"}.`;
        return null;
      });
  }

  function statusNoticeNode(): HTMLElement | null {
    return statusNotice ? el("div", "tg-notice", statusNotice) : null;
  }

  function allEntries(): GuideCatalogEntry[] {
    const hiddenReleases = new Set(loadHiddenReleases());
    const hiddenGuides = new Set(loadHiddenGuides());
    const merged = new Map<string, GuideCatalogEntry>();
    for (const entry of remoteEntries) {
      if (hiddenReleases.has(entry.release) || hiddenGuides.has(`${entry.release}::${entry.id}`)) continue;
      merged.set(`${entry.release}::${entry.id}`, entry);
    }
    for (const guide of loadLocalGuides()) {
      const entry = localGuideCatalogEntry(guide);
      if (hiddenReleases.has(entry.release) || hiddenGuides.has(`${entry.release}::${entry.id}`)) continue;
      merged.set(`${entry.release}::${entry.id}`, entry);
    }
    return [...merged.values()]
      .map((entry) => {
        const ticket = loadTicketLink(entry.release, entry.id) ?? entry.ticket;
        return ticket ? { ...entry, ticket } : entry;
      })
      .sort((a, b) => `${a.release}/${a.id}`.localeCompare(`${b.release}/${b.id}`));
  }

  function allReleaseNames(): string[] {
    const hiddenReleases = new Set(loadHiddenReleases());
    const names = new Set<string>();
    for (const entry of allEntries()) names.add(entry.release);
    for (const release of loadLocalReleases()) {
      if (!hiddenReleases.has(release)) names.add(release);
    }
    return [...names].sort((a, b) => b.localeCompare(a));
  }

  function setView(next: View): void {
    view = next;
    renamingRelease = null;
    renameError = "";
    createReleaseOpen = false;
    createReleaseError = "";
    render();
  }

  function openEditor(release?: string, guideId?: string): void {
    const local = release && guideId ? getLocalGuide(release, guideId) : null;
    editorState = {
      release,
      guideId,
      text: stringifyGuideYaml(local ?? NEW_GUIDE),
      error: "",
      notice: "",
      loading: false,
    };
    setView({ name: "editor" });
    if (release && guideId && !local) {
      const state = editorState;
      state.loading = true;
      render();
      void loadGuide(`/guides/releases/${encodeURIComponent(release)}/${encodeURIComponent(guideId)}.json`).then(
        (result) => {
          if (editorState !== state || destroyed) return;
          state.loading = false;
          if (result.success) {
            state.text = stringifyGuideYaml(result.guide);
          } else if (result.kind === "invalid") {
            state.error = (result.issues ?? []).map((issue) => `${issue.path}: ${issue.message}`).join("\n");
          } else {
            state.error = "Guide not found in the static catalog.";
          }
          if (view.name === "editor") render();
        },
      );
    }
  }

  function defaultRecordForm(): RecordFormState {
    const releases = allReleaseNames();
    return {
      startUrl: window.location.origin,
      id: "RECORDED-GUIDE",
      title: "Recorded guide",
      application: "my-app",
      release: releases[0] ?? new Date().toISOString().slice(0, 10),
      feature: "",
      ticketId: "",
      ticketUrl: "",
      readyFirst: true,
    };
  }

  function saveRecordedGuide(incoming: RecordingPayload): void {
    const parsed = GuideSchema.safeParse({
      ...incoming,
      feature: incoming.feature || undefined,
      status: "active",
    });
    if (!parsed.success) {
      recordError = `The recording could not be saved as a guide:\n${parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
        .join("\n")}`;
      return;
    }
    const guide = parsed.data;
    if (activeRecording) {
      activeRecording.saved = guide;
      activeRecording.state = "stopped";
    }
    recordNotice = `Saved "${guide.title}" to your browser library.`;
    void persistGuide(guide).then((writtenPath) => {
      recordNotice = writtenPath
        ? `Saved "${guide.title}" to ${writtenPath} and your browser library.`
        : `Saved "${guide.title}" to your browser library. Connect a repo folder to save YAML files under guides/releases.`;
      if (view.name === "record") render();
    });
  }

  function startRecordingInPopup(): void {
    if (!recordForm) recordForm = defaultRecordForm();
    recordError = "";
    recordNotice = "";
    recordConnectionHint = "";

    let start: URL;
    try {
      start = new URL(recordForm.startUrl.trim());
    } catch {
      recordError = "Enter a valid application URL (for example http://localhost:3000/payments/new).";
      return;
    }
    if (start.protocol !== "http:" && start.protocol !== "https:") {
      recordError = "The application URL must start with http:// or https://.";
      return;
    }
    if (!recordForm.id.trim() || !recordForm.title.trim() || !recordForm.application.trim() || !recordForm.release.trim()) {
      recordError = "Guide id, title, application, and release are required.";
      return;
    }
    if (recordForm.ticketUrl.trim() && !/^https?:\/\//i.test(recordForm.ticketUrl.trim())) {
      recordError = "The ticket link must start with http:// or https://.";
      return;
    }

    const recordUrl = new URL(start.toString());
    recordUrl.searchParams.set("record", "1");
    recordUrl.searchParams.set("recordId", recordForm.id.trim());
    recordUrl.searchParams.set("recordTitle", recordForm.title.trim());
    recordUrl.searchParams.set("recordApplication", recordForm.application.trim());
    recordUrl.searchParams.set("recordRelease", recordForm.release.trim());
    if (recordForm.feature.trim()) recordUrl.searchParams.set("recordFeature", recordForm.feature.trim());
    if (recordForm.ticketId.trim()) recordUrl.searchParams.set("recordTicketId", recordForm.ticketId.trim());
    if (recordForm.ticketUrl.trim()) recordUrl.searchParams.set("recordTicketUrl", recordForm.ticketUrl.trim());
    if (recordForm.readyFirst) recordUrl.searchParams.set("recordReady", "1");
    recordUrl.searchParams.set("recordStart", start.toString());
    recordUrl.searchParams.set("viewer", window.location.origin);

    const popup = window.open(recordUrl.toString(), "_blank");
    if (!popup) {
      recordError = "The browser blocked the new tab. Allow popups for the viewer and try again.";
      render();
      return;
    }
    activeRecording = {
      popup,
      connected: false,
      state: recordForm.readyFirst ? "paused" : "recording",
      draft: null,
      saved: null,
      targetOrigin: start.origin,
    };
    const current = activeRecording;
    current.timer = window.setTimeout(() => {
      if (!activeRecording || activeRecording !== current || current.connected || current.saved) return;
      recordConnectionHint =
        "The application opened, but 4lothru did not start recording there. The target app must load the 4lothru SDK and call Trail.init() at startup.";
      if (view.name === "record") render();
    }, 3000);
    render();
  }

  function handleMessage(event: MessageEvent): void {
    const data = event.data as {
      type?: unknown;
      state?: unknown;
      recording?: unknown;
      run?: unknown;
    } | null;
    if (!data || typeof data !== "object") return;

    if (data.type === "4lothru:recording" && activeRecording) {
      if (activeRecording.targetOrigin && event.origin !== activeRecording.targetOrigin) return;
      if (!data.recording || typeof data.recording !== "object") return;
      const incoming = data.recording as RecordingPayload;
      activeRecording.connected = true;
      recordConnectionHint = "";
      activeRecording.draft = incoming;
      if (data.state === "recording" || data.state === "paused" || data.state === "stopped") {
        activeRecording.state = data.state;
      }
      if (data.state === "stopped") saveRecordedGuide(incoming);
      if (view.name === "record") render();
      return;
    }

    if (data.type === "4lothru:evidence") {
      const raw =
        data.run && typeof data.run === "object"
          ? { ...(data.run as Record<string, unknown>), sourceOrigin: event.origin }
          : data.run;
      const parsed = EvidenceRunSchema.safeParse(raw);
      if (!parsed.success) return;
      void saveEvidenceRun(parsed.data).then(() => {
        window.dispatchEvent(new Event("4lothru:evidence-updated"));
        if (view.name === "evidence" || view.name === "guide") render();
      });
    }
  }
  window.addEventListener("message", handleMessage);

  function renderHeader(title: string, hint: string, includeCatalogCode = true): HTMLElement {
    const header = el("header", "tg-viewer-header");
    const titleWrap = el("div");
    titleWrap.append(
      el("p", "tg-viewer-eyebrow", "4lothru · interactive guides"),
      el("h1", "tg-viewer-title", title),
    );
    const hintNode = el("p", "tg-viewer-hint");
    hintNode.append(document.createTextNode(hint));
    if (includeCatalogCode) hintNode.append(el("code", undefined, catalogUrl));
    titleWrap.append(hintNode);
    const notice = statusNoticeNode();
    if (notice) titleWrap.appendChild(notice);
    header.append(titleWrap);
    return header;
  }

  function renderTopActions(): HTMLElement {
    const actions = el("div", "tg-viewer-actions");
    actions.append(
      button("Create release", "tg-btn tg-btn-secondary", () => {
        createReleaseOpen = !createReleaseOpen;
        render();
      }),
      button("● Record a guide", "tg-btn tg-btn-primary", () => {
        if (!recordForm) recordForm = defaultRecordForm();
        setView({ name: "record" });
      }),
      button("Import YAML", "tg-btn tg-btn-secondary", () => openEditor()),
      button("Evidence", "tg-btn tg-btn-secondary", () => setView({ name: "evidence" })),
      button(
        hasRepoDestination() ? "Change repo folder" : "Connect repo folder",
        "tg-btn tg-btn-secondary",
        () => {
          void connectRepoFolder();
        },
      ),
    );
    const label = el("label", "tg-settings-toggle");
    const input = el("input");
    input.type = "checkbox";
    input.checked = loadSettings().recordingEnabled;
    input.addEventListener("change", () => {
      saveSettings({ recordingEnabled: input.checked });
    });
    label.append(input, el("span", undefined, "Allow recording"));
    actions.appendChild(label);
    return actions;
  }

  function renderCreateReleaseForm(): HTMLElement {
    const form = el("form", "tg-viewer-card");
    const title = el("h2", undefined, "Create release");
    title.style.marginTop = "0";
    const row = el("div", "tg-viewer-inline-actions");
    const input = el("input", "tg-input");
    input.type = "text";
    input.placeholder = "2026.09.01";
    input.setAttribute("aria-label", "Release name");
    const submit = el("button", "tg-btn tg-btn-primary", "Create");
    submit.type = "submit";
    const cancel = button("Cancel", "tg-btn tg-btn-secondary", () => {
      createReleaseOpen = false;
      createReleaseError = "";
      render();
    });
    row.append(input, submit, cancel);
    form.append(title, row);
    if (createReleaseError) form.append(el("p", "tg-form-error", createReleaseError));
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      try {
        const release = normalizeReleaseName(input.value);
        addLocalRelease(release);
        if (repoFolder) {
          void repoFolder
            .getDirectoryHandle(release, { create: true })
            .then(() => {
              statusNotice = `Release "${release}" ready in guides/releases/${release}.`;
            })
            .catch(() => undefined);
        } else if (repoApiBase) {
          void createReleaseInApi(repoApiBase, release)
            .then(() => {
              statusNotice = `Release "${release}" ready in guides/releases/${release}.`;
            })
            .catch((error: unknown) => {
              statusNotice = `Release "${release}" added in the viewer, but could not create the folder: ${
                error instanceof Error ? error.message : "API request failed"
              }`;
            });
        }
        createReleaseOpen = false;
        createReleaseError = "";
        setView({ name: "release", release });
      } catch (error) {
        createReleaseError = error instanceof Error ? error.message : "Could not create release.";
        render();
      }
    });
    return form;
  }

  function makeRenameReleaseForm(release: string, afterRename: (next: string) => void): HTMLFormElement {
    const form = el("form", "tg-viewer-inline-actions");
    const input = el("input", "tg-input");
    input.type = "text";
    input.value = release;
    input.setAttribute("aria-label", "Release name");
    const save = el("button", "tg-btn tg-btn-primary", "Save");
    save.type = "submit";
    form.append(
      input,
      save,
      button("Cancel", "tg-btn tg-btn-secondary", () => {
        renamingRelease = null;
        renameError = "";
        render();
      }),
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      try {
        const next = normalizeReleaseName(input.value);
        if (next !== release) {
          renameLocalRelease(release, next);
          statusNotice = `Renamed release "${release}" to "${next}".`;
          if (repoApiBase) {
            void renameReleaseInApi(repoApiBase, release, next).catch((error: unknown) => {
              statusNotice = `Renamed in the viewer, but could not rename the folder: ${
                error instanceof Error ? error.message : "API request failed"
              }`;
            });
          } else {
            void fetch(`/guides/releases/${encodeURIComponent(release)}`, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ release: next }),
            }).catch(() => undefined);
          }
        }
        renamingRelease = null;
        renameError = "";
        afterRename(next);
      } catch (error) {
        renameError = error instanceof Error ? error.message : "Could not rename release.";
        render();
      }
    });
    return form;
  }

  function deleteReleaseAction(release: string, afterDelete: () => void): void {
    if (typeof window.confirm === "function" && !window.confirm(`Delete release "${release}" and its local guides?`)) {
      return;
    }
    removeLocalRelease(release);
    hideLocalRelease(release);
    remoteEntries = remoteEntries.filter((entry) => entry.release !== release);
    if (repoFolder) void removeReleaseFolder(repoFolder, release);
    if (repoApiBase) void removeReleaseFromApi(repoApiBase, release);
    void fetch(`/guides/releases/${encodeURIComponent(release)}`, { method: "DELETE" }).catch(
      () => undefined,
    );
    statusNotice = `Deleted release "${release}" from the viewer.`;
    afterDelete();
  }

  function renderHome(): void {
    const token = ++renderToken;
    const header = renderHeader(
      "Releases",
      "Select a release to open its guides for this environment. Catalog: ",
    );
    header.appendChild(renderTopActions());
    const nodes: Node[] = [header];
    if (createReleaseOpen) nodes.push(renderCreateReleaseForm());

    if (catalogStatus === "loading") {
      nodes.push(el("p", "tg-viewer-hint", "Loading releases…"));
    } else if (catalogStatus === "error") {
      const content = el("div", "tg-viewer-error");
      content.append(el("h2", undefined, "Unable to load guides"));
      const message = el("p");
      message.append(document.createTextNode("Check that the guide catalog is available at "));
      message.append(el("code", undefined, catalogUrl));
      message.append(document.createTextNode("."));
      content.append(
        message,
        el(
          "p",
          "tg-viewer-hint",
          catalogError instanceof Error ? catalogError.message : "The guide catalog request failed.",
        ),
      );
      const retry = el("button", "tg-viewer-retry", "Retry");
      retry.type = "button";
      retry.addEventListener("click", () => {
        void loadCatalog();
      });
      content.appendChild(retry);
      nodes.push(content);
    } else {
      const entries = allEntries();
      const releases = allReleaseNames();
      const grouped = new Map<string, GuideCatalogEntry[]>();
      for (const release of releases) grouped.set(release, []);
      for (const entry of entries) {
        const current = grouped.get(entry.release) ?? [];
        current.push(entry);
        grouped.set(entry.release, current);
      }
      if (grouped.size === 0) {
        nodes.push(el("p", "tg-viewer-hint", "No releases are available for this environment yet."));
      }
      for (const [release, releaseGuides] of grouped) {
        const section = el("section", "tg-viewer-release");
        const card = el("div", "tg-viewer-release-card");
        const heading = el("h2", "tg-viewer-release-title");
        heading.append(
          document.createTextNode(release),
          el(
            "span",
            "tg-viewer-release-count",
            `${releaseGuides.length} ${releaseGuides.length === 1 ? "guide" : "guides"}`,
          ),
        );
        const controls = el("div", "tg-viewer-inline-actions");
        if (renamingRelease === release) {
          controls.appendChild(
            makeRenameReleaseForm(release, () => {
              render();
            }),
          );
        } else {
          const open = button("Open release →", "tg-btn tg-btn-secondary", () =>
            setView({ name: "release", release }),
          );
          open.dataset.release = release;
          open.classList.add("tg-viewer-release-link");
          controls.append(
            open,
            button("Rename release", "tg-btn tg-btn-secondary", () => {
              renamingRelease = release;
              renameError = "";
              render();
            }),
            button("Delete release", "tg-btn tg-btn-secondary tg-btn-danger", () =>
              deleteReleaseAction(release, () => render()),
            ),
          );
        }
        card.append(heading, controls);
        if (renameError && renamingRelease === release) card.appendChild(el("p", "tg-form-error", renameError));
        section.appendChild(card);
        nodes.push(section);
      }
    }

    if (token === renderToken && !destroyed) page.replaceChildren(...nodes);
  }

  function renderRelease(release: string): void {
    const token = ++renderToken;
    const entries = allEntries().filter((entry) => entry.release === release);
    const header = renderHeader("Release", "Select a guide to open the application and start testing.", false);
    const titleWrap = header.firstElementChild as HTMLElement | null;
    if (titleWrap) {
      const h1 = titleWrap.querySelector("h1");
      if (h1) h1.textContent = release;
    }
    header.appendChild(renderTopActions());
    const nodes: Node[] = [];
    const back = button("← All releases", "tg-back-link", () => setView({ name: "home" }));
    back.style.display = "block";
    back.style.textAlign = "left";

    const admin = el("div", "tg-viewer-inline-actions");
    admin.style.marginBottom = "18px";
    if (renamingRelease === release) {
      admin.appendChild(
        makeRenameReleaseForm(release, (next) => {
          setView({ name: "release", release: next });
        }),
      );
    } else {
      admin.append(
        button("Rename release", "tg-btn tg-btn-secondary", () => {
          renamingRelease = release;
          renameError = "";
          render();
        }),
        button("Delete release", "tg-btn tg-btn-secondary tg-btn-danger", () =>
          deleteReleaseAction(release, () => setView({ name: "home" })),
        ),
        button("● Record a guide", "tg-btn tg-btn-secondary", () => {
          if (!recordForm) recordForm = defaultRecordForm();
          recordForm.release = release;
          setView({ name: "record" });
        }),
        button("Import YAML", "tg-btn tg-btn-secondary", () => openEditor()),
      );
    }
    if (renameError) admin.appendChild(el("p", "tg-form-error", renameError));

    nodes.push(header, back, admin);
    if (entries.length === 0) {
      nodes.push(el("p", "tg-viewer-hint", "No guides are available in this release."));
    } else {
      const list = el("div", "tg-viewer-list");
      for (const entry of entries) {
        const link = el("a", "tg-viewer-guide");
        link.href = "#";
        link.dataset.guideId = entry.id;
        link.dataset.release = entry.release;
        link.addEventListener("click", (event) => {
          event.preventDefault();
          setView({ name: "guide", release: entry.release, guideId: entry.id });
        });
        const summary = el("div", "tg-viewer-guide-summary");
        summary.append(el("h3", "tg-viewer-guide-title", entry.title));
        const meta = el("p", "tg-viewer-guide-meta");
        meta.append(
          el(
            "span",
            undefined,
            `${entry.id} · ${entry.application} · ${entry.stepCount} ${
              entry.stepCount === 1 ? "step" : "steps"
            }`,
          ),
        );
        if (entry.local) meta.appendChild(el("span", "tg-viewer-badge", "imported"));
        if (entry.status !== "active") {
          meta.appendChild(el("span", `tg-viewer-badge tg-viewer-badge-${entry.status}`, entry.status));
        }
        summary.appendChild(meta);
        link.append(summary, el("span", "tg-viewer-guide-action", "View guide →"));
        list.appendChild(link);
      }
      nodes.push(list);
    }
    if (token === renderToken && !destroyed) page.replaceChildren(...nodes);
  }

  function renderGuide(release: string, guideId: string): void {
    const token = ++renderToken;
    const local = getLocalGuide(release, guideId);
    const back = button("← Back to release", "tg-back-link", () => setView({ name: "release", release }));
    back.style.display = "block";
    back.style.textAlign = "left";
    if (!local) page.replaceChildren(back, el("p", "tg-viewer-hint", "Loading guide…"));

    const draw = (guide: Guide, issues?: GuideValidationIssue[], errorTitle?: string, errorDetail?: string): void => {
      if (token !== renderToken || destroyed) return;
      const nodes: Node[] = [back];
      if (errorTitle) {
        const card = el("div", "tg-viewer-error");
        card.append(el("h2", undefined, errorTitle));
        if (errorDetail) card.appendChild(el("p", undefined, errorDetail));
        if (issues && issues.length > 0) {
          const list = el("ul");
          for (const issue of issues) list.appendChild(el("li", undefined, `${issue.path}: ${issue.message}`));
          card.appendChild(list);
        }
        nodes.push(card);
        page.replaceChildren(...nodes);
        return;
      }
      if (!guide) {
        nodes.push(el("p", "tg-viewer-hint", "Loading guide…"));
        page.replaceChildren(...nodes);
        return;
      }

      const header = el("div");
      const notice = statusNoticeNode();
      if (notice) header.appendChild(notice);
      const titleRow = el("div", "tg-viewer-inline-actions");
      titleRow.append(
        el("h1", "tg-viewer-title", guide.title),
        el("span", `tg-viewer-badge tg-viewer-badge-${guide.status}`, guide.status),
      );
      header.appendChild(titleRow);
      if (guide.status === "superseded" && guide.supersededBy) {
        const notice = el("div", "tg-notice");
        notice.append(document.createTextNode("This guide is superseded by "));
        const link = button(guide.supersededBy.id, "tg-link-button", () =>
          setView({ name: "guide", release: guide.supersededBy!.release, guideId: guide.supersededBy!.id }),
        );
        notice.append(link, document.createTextNode("."));
        header.appendChild(notice);
      } else if (guide.status === "archived") {
        header.appendChild(
          el("div", "tg-notice tg-notice-archived", "This guide is archived and may no longer match the application."),
        );
      }
      const meta = el("dl", "tg-meta-list");
      const rows: Array<[string, string]> = [
        ["Release", release],
        ["Application", guide.application],
        ["Feature", guide.feature ?? guide.title],
      ];
      for (const [label, value] of rows) {
        meta.append(el("dt", undefined, label), el("dd", undefined, value));
      }
      header.appendChild(meta);
      header.appendChild(el("p", "tg-viewer-hint", `${guide.steps.length} test steps`));

      const ticket = loadTicketLink(release, guideId) ?? guide.ticket;
      if (ticket && (ticket.url || ticket.id)) {
        const line = el("p", "tg-viewer-hint");
        line.append(document.createTextNode("Ticket: "));
        if (ticket.url) {
          const anchor = el("a", undefined, ticket.label || ticket.id || ticket.url);
          anchor.href = ticket.url;
          anchor.target = "_blank";
          anchor.rel = "noreferrer";
          line.appendChild(anchor);
        } else {
          line.append(document.createTextNode(ticket.id ?? ""));
        }
        header.appendChild(line);
      }

      const actions = el("div", "tg-guide-actions");
      actions.append(
        button("Start Test", "tg-btn tg-btn-primary", () => {
          const url = new URL(guide.start.url, window.location.href);
          url.searchParams.set("trail", guide.id);
          url.searchParams.set("release", release);
          url.searchParams.set("evidence", "1");
          url.searchParams.set("viewer", window.location.origin);
          if (loadSettings().recordingEnabled) url.searchParams.set("recording", "1");
          if (ticket?.url) url.searchParams.set("ticket", ticket.url);
          if (getLocalGuide(release, guide.id)) url.searchParams.set("guide", guideDataUrl(guide));
          const popup = window.open(url.toString(), "_blank");
          if (!popup) window.location.href = url.toString();
        }),
        button("Evidence", "tg-btn tg-btn-secondary", () => setView({ name: "evidence", release, guideId })),
        button("Edit YAML", "tg-btn tg-btn-secondary", () => openEditor(release, guideId)),
        button("Delete guide", "tg-btn tg-btn-secondary tg-btn-danger", () => {
          if (typeof window.confirm === "function" && !window.confirm(`Delete guide "${guide.title}"?`)) return;
          if (getLocalGuide(release, guideId)) removeLocalGuide(release, guideId);
          else {
            hideLocalGuide(release, guideId);
            remoteEntries = remoteEntries.filter(
              (entry) => !(entry.release === release && entry.id === guideId),
            );
            void fetch(
              `/guides/releases/${encodeURIComponent(release)}/${encodeURIComponent(guideId)}.json`,
              { method: "DELETE" },
            ).catch(() => undefined);
          }
          if (repoFolder) void removeGuideYaml(repoFolder, release, guideId);
          if (repoApiBase) void removeGuideFromApi(repoApiBase, release, guideId);
          statusNotice = `Deleted guide "${guideId}" from the viewer.`;
          setView({ name: "release", release });
        }),
      );
      header.appendChild(actions);
      nodes.push(header);

      const runSection = el("section", "tg-run-history");
      runSection.append(el("h2", undefined, "Runs"));
      const runList = el("div");
      runSection.appendChild(runList);
      nodes.push(runSection);
      page.replaceChildren(...nodes);

      void listEvidenceRuns({ release, guideId }).then((runs) => {
        if (token !== renderToken || destroyed) return;
        runList.replaceChildren();
        runSection.querySelector("h2")!.textContent = `Runs (${runs.length})`;
        if (runs.length === 0) {
          runList.appendChild(el("p", "tg-viewer-hint", "No runs recorded for this guide yet."));
          return;
        }
        const list = el("ul", "tg-run-list");
        for (const run of runs) {
          const item = el("li", "tg-run-item");
          const summary = el("span");
          summary.append(
            document.createTextNode(`${run.title ?? run.guideId} · ${new Date(run.startedAt).toLocaleString()} `),
          );
          const badge = el(
            "span",
            `tg-health-badge ${
              run.status === "passed"
                ? "tg-health-passed"
                : run.status === "running"
                  ? "tg-health-running"
                  : "tg-health-failed"
            }`,
            run.status,
          );
          summary.appendChild(badge);
          item.appendChild(summary);
          item.appendChild(
            button("View evidence", "tg-link-button", () => setView({ name: "evidence", release, guideId })),
          );
          list.appendChild(item);
        }
        runList.appendChild(list);
      });
    };

    if (local) {
      draw(local);
      return;
    }

    void loadGuide(
      `${baseUrl}/releases/${encodeURIComponent(release)}/${encodeURIComponent(guideId)}.json`,
    ).then((result) => {
      if (token !== renderToken || destroyed) return;
      if (result.success) {
        draw(result.guide);
      } else if (result.kind === "not-found") {
        draw(undefined as unknown as Guide, undefined, "4lothru Guide Not Found", `${guideId}\nRelease ${release}`);
      } else if (result.kind === "network-error") {
        draw(
          undefined as unknown as Guide,
          undefined,
          "Unable to Load 4lothru Guide",
          "A network error prevented this guide from loading. Check your connection and try again.",
        );
      } else if (result.kind === "server-error") {
        draw(
          undefined as unknown as Guide,
          undefined,
          "Unable to Load 4lothru Guide",
          "The guide server returned an error. Try again later.",
        );
      } else {
        draw(undefined as unknown as Guide, result.issues, "Invalid 4lothru Guide", `${guideId} failed validation.`);
      }
    });
  }

  function renderRecord(): void {
    const token = ++renderToken;
    if (!recordForm) recordForm = defaultRecordForm();
    const formState = recordForm;
    const nodes: Node[] = [];
    const back = button("← All releases", "tg-back-link", () => setView({ name: "home" }));
    back.style.display = "block";
    back.style.textAlign = "left";
    nodes.push(back);
    const header = el("header", "tg-viewer-header");
    const titleWrap = el("div");
    titleWrap.append(
      el("p", "tg-viewer-eyebrow", "Recorder"),
      el("h1", "tg-viewer-title", "Record a guide in your application"),
      el(
        "p",
        "tg-viewer-hint",
        "Open your application, perform the feature steps, and save the recording as a guide in your browser library.",
      ),
    );
    header.appendChild(titleWrap);
    nodes.push(header);
    const recordStatus = statusNoticeNode();
    if (recordStatus) nodes.push(recordStatus);

    const form = el("div", "tg-viewer-card tg-viewer-form-grid");
    const addField = (
      labelText: string,
      key: keyof Pick<RecordFormState, "startUrl" | "id" | "title" | "application" | "release" | "feature" | "ticketId" | "ticketUrl">,
      options: { type?: string; wide?: boolean; placeholder?: string } = {},
    ): void => {
      const label = el("label", `tg-field${options.wide ? " tg-field-wide" : ""}`);
      label.append(document.createTextNode(labelText));
      const input = el("input");
      input.type = options.type ?? "text";
      if (options.placeholder) input.placeholder = options.placeholder;
      input.value = formState[key];
      input.disabled = Boolean(activeRecording && !activeRecording.saved);
      input.addEventListener("input", () => {
        formState[key] = input.value;
      });
      label.appendChild(input);
      form.appendChild(label);
    };
    addField("Application start URL", "startUrl", { type: "url", wide: true, placeholder: `${window.location.origin}/` });
    addField("Guide ID", "id");
    addField("Title", "title");
    addField("Application name", "application");
    addField("Release", "release");
    addField("Feature (optional)", "feature");
    addField("Ticket ID (optional)", "ticketId");
    addField("Ticket link (optional)", "ticketUrl", { type: "url", wide: true });
    const checkLabel = el("label", "tg-settings-toggle tg-field-wide");
    const checkbox = el("input");
    checkbox.type = "checkbox";
    checkbox.checked = formState.readyFirst;
    checkbox.disabled = Boolean(activeRecording && !activeRecording.saved);
    checkbox.addEventListener("change", () => {
      formState.readyFirst = checkbox.checked;
    });
    checkLabel.append(checkbox, el("span", undefined, "Let me log in / set up first before recording starts"));
    form.appendChild(checkLabel);
    nodes.push(form);

    const actions = el("div", "tg-guide-actions");
    actions.append(
      button(
        activeRecording && !activeRecording.saved ? "Recording in application…" : "Open application & record",
        "tg-btn tg-btn-primary",
        () => {
          if (activeRecording && !activeRecording.saved) return;
          startRecordingInPopup();
        },
      ),
    );
    if (activeRecording && !activeRecording.saved) {
      if (activeRecording.connected && activeRecording.state === "paused") {
        actions.appendChild(
          button("Start recording", "tg-btn tg-btn-primary", () => {
            activeRecording?.popup?.postMessage(
              { type: "4lothru:record-start" },
              activeRecording.targetOrigin || "*",
            );
          }),
        );
      }
      actions.appendChild(
        button("Stop & save", "tg-btn tg-btn-secondary", () => {
          activeRecording?.popup?.postMessage(
            { type: "4lothru:record-stop" },
            activeRecording.targetOrigin || "*",
          );
        }),
      );
    }
    if (activeRecording?.saved) {
      const saved = activeRecording.saved;
      actions.append(
        button("Open saved guide", "tg-btn tg-btn-secondary", () =>
          setView({ name: "guide", release: saved.release, guideId: saved.id }),
        ),
        button("Edit YAML", "tg-btn tg-btn-secondary", () => openEditor(saved.release, saved.id)),
        button("Download YAML", "tg-btn tg-btn-secondary", () =>
          downloadFile(`${saved.id}.yaml`, stringifyGuideYaml(saved), "text/yaml"),
        ),
      );
    }
    actions.append(button("Import YAML instead", "tg-btn tg-btn-secondary", () => openEditor()));
    if (!hasRepoDestination()) {
      actions.appendChild(
        button("Connect repo folder", "tg-btn tg-btn-secondary", () => {
          void connectRepoFolder();
        }),
      );
    }
    nodes.push(actions);

    if (recordError) nodes.push(el("p", "tg-form-error", recordError));
    if (recordNotice) nodes.push(el("div", "tg-notice", recordNotice));
    if (recordConnectionHint) {
      const hint = el("div", "tg-notice tg-notice-archived");
      hint.append(
        el("strong", undefined, "Recorder not detected in the application tab."),
        el("p", undefined, recordConnectionHint),
        el(
          "p",
          undefined,
          "Install the SDK in your app (`import { Trail } from \"4lothru\"; void Trail.init();`) and reload it.",
        ),
      );
      nodes.push(hint);
    }

    if (activeRecording) {
      const live = el("section", "tg-record-live");
      const heading = el("h2", undefined, "Live recording");
      heading.style.marginTop = "0";
      const draft = activeRecording.draft;
      const steps = draft?.steps ?? [];
      const statusText = activeRecording.connected
        ? activeRecording.state === "paused"
          ? "Recorder ready. Log in or navigate, then start recording."
          : "Recorder connected. Perform the steps in the application tab."
        : "Waiting for the recorder inside the application…";
      live.append(
        heading,
        el("p", "tg-viewer-hint", `${statusText}${draft?.id ? ` Guide: ${draft.id} · ${steps.length} step(s).` : ""}`),
      );
      if (steps.length > 0) {
        const list = el("div", "tg-record-steps");
        steps.forEach((step, index) => {
          const item = el("div", "tg-record-step");
          item.append(
            el("strong", undefined, `${index + 1}. ${step.action} · ${step.id}`),
            el("p", undefined, step.instruction),
          );
          if (step.target) item.appendChild(el("p", "tg-viewer-hint", `Target: ${targetSummary(step.target)}`));
          if (step.value) item.appendChild(el("p", "tg-viewer-hint", `Value: ${step.value}`));
          list.appendChild(item);
        });
        live.appendChild(list);
      }
      nodes.push(live);
    }

    if (token === renderToken && !destroyed) page.replaceChildren(...nodes);
  }

  function parseEditorText(): Guide | null {
    const state = editorState;
    if (!state) return null;
    state.error = "";
    state.notice = "";
    const trimmed = state.text.trim();
    const result = trimmed.startsWith("{") ? parseGuideJson(state.text) : parseGuideYaml(state.text);
    if (!result.success) {
      state.error = result.issues.map((issue) => `${issue.path}: ${issue.message}`).join("\n");
      return null;
    }
    return result.guide;
  }

  function renderEditor(): void {
    const token = ++renderToken;
    const state = editorState;
    if (!state) return;
    const nodes: Node[] = [];
    const back = button(
      state.release ? "← Back to release" : "← All releases",
      "tg-back-link",
      () => setView(state.release ? { name: "release", release: state.release } : { name: "home" }),
    );
    back.style.display = "block";
    back.style.textAlign = "left";
    nodes.push(back);
    const header = el("header", "tg-viewer-header");
    const titleWrap = el("div");
    titleWrap.append(
      el("p", "tg-viewer-eyebrow", "Editor"),
      el("h1", "tg-viewer-title", state.guideId ? "Edit / export guide" : "Import or record a guide"),
      el(
        "p",
        "tg-viewer-hint",
        "Paste a YAML or JSON guide, validate it, and save it to this browser's local library. Download YAML to share it.",
      ),
    );
    header.appendChild(titleWrap);
    nodes.push(header);
    const editorStatus = statusNoticeNode();
    if (editorStatus) nodes.push(editorStatus);

    const actions = el("div", "tg-viewer-inline-actions");
    actions.style.marginBottom = "12px";
    const fileLabel = el("label", "tg-btn tg-btn-secondary");
    fileLabel.append(document.createTextNode("Import YAML / JSON"));
    const fileInput = el("input");
    fileInput.type = "file";
    fileInput.accept = ".yaml,.yml,.json,application/json,text/yaml";
    fileInput.style.display = "none";
    fileInput.addEventListener("change", () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      void file.text().then((content) => {
        state.text = content;
        const parsed = content.trim().startsWith("{") ? parseGuideJson(content) : parseGuideYaml(content);
        if (!parsed.success) {
          state.error = parsed.issues.map((issue) => `${issue.path}: ${issue.message}`).join("\n");
        } else {
          state.notice = `Loaded ${parsed.guide.id} — ${parsed.guide.title}.`;
        }
        if (view.name === "editor") render();
      });
    });
    fileLabel.appendChild(fileInput);
    actions.append(
      fileLabel,
      button("Validate", "tg-btn tg-btn-secondary", () => {
        const guide = parseEditorText();
        if (guide) state.notice = `Valid guide: ${guide.id} (${guide.steps.length} steps).`;
        render();
      }),
    );
    nodes.push(actions);

    const textarea = el("textarea", "tg-textarea");
    textarea.value = state.loading ? "Loading guide…" : state.text;
    textarea.setAttribute("aria-label", "Guide YAML or JSON");
    textarea.disabled = state.loading;
    textarea.spellcheck = false;
    textarea.addEventListener("input", () => {
      state.text = textarea.value;
    });
    nodes.push(textarea);
    if (state.error) nodes.push(el("p", "tg-form-error", state.error));
    if (state.notice) nodes.push(el("div", "tg-notice", state.notice));

    const footer = el("div", "tg-guide-actions");
    const save = button("Save to browser library", "tg-btn tg-btn-primary", () => {
      const guide = parseEditorText();
      if (!guide) {
        render();
        return;
      }
      void persistGuide(guide).then((writtenPath) => {
        if (writtenPath) {
          statusNotice = `Saved "${guide.title}" to ${writtenPath} and the browser library.`;
        }
        setView({ name: "guide", release: guide.release, guideId: guide.id });
      });
    });
    save.disabled = state.loading;
    const download = button("Download YAML", "tg-btn tg-btn-secondary", () => {
      const guide = parseEditorText();
      if (!guide) {
        render();
        return;
      }
      downloadFile(`${guide.id}.yaml`, stringifyGuideYaml(guide), "text/yaml");
      state.notice = `Downloaded ${guide.id}.yaml.`;
      render();
    });
    footer.append(save, download);
    if (!hasRepoDestination()) {
      footer.appendChild(
        button("Connect repo folder", "tg-btn tg-btn-secondary", () => {
          void connectRepoFolder();
        }),
      );
    }
    if (state.release && state.guideId) {
      footer.appendChild(
        button("Delete guide", "tg-btn tg-btn-secondary tg-btn-danger", () => {
          if (typeof window.confirm === "function" && !window.confirm("Delete this guide?")) return;
          if (getLocalGuide(state.release!, state.guideId!)) {
            removeLocalGuide(state.release!, state.guideId!);
          } else {
            hideLocalGuide(state.release!, state.guideId!);
            remoteEntries = remoteEntries.filter(
              (entry) => !(entry.release === state.release && entry.id === state.guideId),
            );
            void fetch(
              `/guides/releases/${encodeURIComponent(state.release!)}/${encodeURIComponent(state.guideId!)}.json`,
              { method: "DELETE" },
            ).catch(() => undefined);
          }
          if (repoFolder) void removeGuideYaml(repoFolder, state.release!, state.guideId!);
          if (repoApiBase) void removeGuideFromApi(repoApiBase, state.release!, state.guideId!);
          statusNotice = `Deleted guide "${state.guideId}" from the viewer.`;
          setView({ name: "release", release: state.release! });
        }),
      );
    }
    nodes.push(footer);
    if (token === renderToken && !destroyed) page.replaceChildren(...nodes);
  }

  function renderEvidence(release?: string, guideId?: string): void {
    const token = ++renderToken;
    const nodes: Node[] = [];
    const back = button(
      release && guideId ? "← Back to guide" : "← All releases",
      "tg-back-link",
      () => setView(release && guideId ? { name: "guide", release, guideId } : { name: "home" }),
    );
    back.style.display = "block";
    back.style.textAlign = "left";
    nodes.push(back);
    const header = el("header", "tg-viewer-header");
    const titleWrap = el("div");
    const entry = release && guideId
      ? allEntries().find((item) => item.release === release && item.id === guideId)
      : undefined;
    const title = release && guideId ? entry?.title ?? guideId : "All evidence";
    titleWrap.append(
      el("p", "tg-viewer-eyebrow", "Test evidence"),
      el("h1", "tg-viewer-title", title),
      el(
        "p",
        "tg-viewer-hint",
        release && guideId ? `${release} / ${guideId}` : "Every guide run recorded in this browser",
      ),
    );
    header.appendChild(titleWrap);
    nodes.push(header);
    const evidenceStatus = statusNoticeNode();
    if (evidenceStatus) nodes.push(evidenceStatus);
    const container = el("div", "tg-evidence-list");
    container.appendChild(el("p", "tg-viewer-hint", "Loading evidence…"));
    nodes.push(container);
    page.replaceChildren(...nodes);

    void listEvidenceRuns({ release, guideId }).then((runs) => {
      if (token !== renderToken || destroyed) return;
      container.replaceChildren();
      const actions = el("div", "tg-viewer-inline-actions");
      actions.style.marginBottom = "12px";
      actions.append(
        button("Download JSON", "tg-btn tg-btn-secondary", () =>
          downloadFile("evidence.json", JSON.stringify(runs, null, 2), "application/json"),
        ),
        button("Download report", "tg-btn tg-btn-secondary", () =>
          downloadFile("evidence-report.html", buildEvidenceReportHtml(runs), "text/html"),
        ),
      );
      container.appendChild(actions);
      if (runs.length === 0) {
        container.appendChild(el("p", "tg-viewer-hint", "No evidence runs recorded yet."));
        return;
      }
      for (const run of runs) {
        const card = el("article", "tg-evidence-run");
        const runHeader = el("header");
        const runTitle = el("div");
        const h2 = el("h2");
        h2.append(
          document.createTextNode(run.title ?? run.guideId),
          el("small", undefined, ` ${run.release} / ${run.guideId}`),
        );
        runTitle.append(
          h2,
          el("p", "tg-viewer-hint", `${new Date(run.startedAt).toLocaleString()} · ${run.status}`),
        );
        const runActions = el("div", "tg-viewer-inline-actions");
        runActions.append(
          button("Rename", "tg-btn tg-btn-secondary", () => {
            const next = window.prompt("Run name", run.title ?? "");
            if (next === null) return;
            const trimmed = next.trim();
            void saveEvidenceRun({ ...run, title: trimmed || undefined }).then(() => render());
          }),
          button("Delete", "tg-btn tg-btn-secondary tg-btn-danger", () => {
            if (typeof window.confirm === "function" && !window.confirm("Delete this run and its evidence?")) return;
            void deleteEvidenceRun(run.id).then(() => render());
          }),
        );
        runHeader.append(runTitle, runActions);
        card.appendChild(runHeader);
        const steps = el("div", "tg-evidence-steps");
        for (const step of run.steps) {
          const stepCard = el("div", "tg-evidence-step");
          stepCard.append(el("strong", undefined, `${step.stepId} · ${step.status}`));
          if (step.detail) stepCard.appendChild(el("p", "tg-viewer-hint", step.detail));
          if (step.screenshot) {
            const image = el("img");
            image.src = step.screenshot;
            image.alt = `Screenshot for ${step.stepId}`;
            stepCard.appendChild(image);
          }
          steps.appendChild(stepCard);
        }
        if (run.completionScreenshot) {
          const stepCard = el("div", "tg-evidence-step");
          stepCard.append(el("strong", undefined, "Completion"));
          const image = el("img");
          image.src = run.completionScreenshot;
          image.alt = "Completion screenshot";
          stepCard.appendChild(image);
          steps.appendChild(stepCard);
        }
        card.appendChild(steps);
        container.appendChild(card);
      }
    });
  }

  function render(): void {
    if (destroyed) return;
    if (view.name === "home") renderHome();
    else if (view.name === "release") renderRelease(view.release);
    else if (view.name === "guide") renderGuide(view.release, view.guideId);
    else if (view.name === "record") renderRecord();
    else if (view.name === "editor") renderEditor();
    else renderEvidence(view.release, view.guideId);
  }

  async function loadCatalog(): Promise<void> {
    const current = ++requestId;
    catalogStatus = "loading";
    catalogError = null;
    if (view.name === "home") render();
    try {
      const response = await fetch(catalogUrl, { credentials: "same-origin" });
      if (current !== requestId || destroyed) return;
      if (!response.ok) throw new Error(`Guide catalog request failed with ${response.status}.`);
      const parsed = GuideCatalogSchema.safeParse(await response.json());
      if (current !== requestId || destroyed) return;
      if (!parsed.success) throw new Error("Guide catalog has an invalid format.");
      remoteEntries = parsed.data;
      catalogStatus = "ready";
    } catch (error) {
      if (current !== requestId || destroyed) return;
      if (allEntries().length > 0) {
        catalogStatus = "ready";
      } else {
        catalogError = error;
        catalogStatus = "error";
      }
    }
    if (view.name === "home") render();
  }

  const ready = Promise.all([
    loadCatalog(),
    loadRepoFolderHandle().then((handle) => {
      if (handle) repoFolder = handle;
    }),
    repoApiPreferred()
      ? detectRepoApi().then((apiBase) => {
          if (apiBase) repoApiBase = apiBase;
        })
      : Promise.resolve(),
  ]).then(() => {
    if (!destroyed) render();
  });

  const handle: ViewerHandle = {
    ready,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      requestId += 1;
      renderToken += 1;
      window.removeEventListener("message", handleMessage);
      if (activeRecording?.timer) window.clearTimeout(activeRecording.timer);
      root.remove();
      document.body.style.overflow = previousBodyOverflow;
      if (activeViewer === handle) activeViewer = null;
    },
  };
  activeViewer = handle;
  return handle;
}
