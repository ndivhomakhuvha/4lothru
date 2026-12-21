import html2canvas from "html2canvas-pro";
import type { EvidenceRun, EvidenceStep, GuideStep, GuideTicket } from "../../guide-schema/src/index.js";
import { saveEvidenceRun } from "./evidence-store.js";
import {
  createScreenshotAnnotation,
  drawCompletionOutcome,
  drawScreenshotAnnotation,
  type ScreenshotAnnotation,
} from "./screenshot-annotation.js";

export interface RunReporterOptions {
  guideId: string;
  release: string;
  totalSteps: number;
  recordingEnabled: boolean;
  /** Capture step screenshots as evidence. Defaults to true. */
  evidenceEnabled?: boolean;
  application?: string;
  title?: string;
  feature?: string;
  ticket?: GuideTicket;
  /** Viewer origin that should receive live evidence via postMessage. */
  viewerOrigin?: string;
}

export interface StepPassDetails {
  healed?: boolean;
  healedTarget?: Record<string, unknown>;
  /** Target element to annotate on the captured screenshot only. */
  screenshotTarget?: HTMLElement | null;
}

function createRunId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Captures per-step screenshots and stores the evidence run locally in the
 * browser. When a guide is launched from the viewer (as a popup/opener), the
 * run is also streamed to the viewer via postMessage so all evidence for a
 * feature lives in one place.
 */
export class RunReporter {
  private readonly options: RunReporterOptions;
  private readonly run: EvidenceRun;
  private pending: Promise<unknown> = Promise.resolve();

  constructor(options: RunReporterOptions) {
    this.options = options;
    const now = new Date().toISOString();
    this.run = {
      id: createRunId(),
      guideId: options.guideId,
      release: options.release,
      application: options.application,
      title: options.title,
      feature: options.feature,
      ticket: options.ticket,
      status: "running",
      recordingEnabled: options.recordingEnabled,
      totalSteps: options.totalSteps,
      startedAt: now,
      steps: [],
      sourceOrigin: typeof window !== "undefined" ? window.location.origin : undefined,
    };
  }

  getRunSnapshot(): EvidenceRun {
    return JSON.parse(JSON.stringify(this.run)) as EvidenceRun;
  }

  stepStarted(step: GuideStep, stepIndex: number): void {
    void this.enqueue(async () => {
      const existing = this.run.steps.find((entry) => entry.stepIndex === stepIndex);
      if (existing) {
        existing.status = "running";
      } else {
        this.run.steps.push({
          stepId: step.id,
          stepIndex,
          status: "running",
          createdAt: new Date().toISOString(),
        });
      }
      await this.publish();
    });
  }

  stepPassed(step: GuideStep, stepIndex: number, details: StepPassDetails = {}): Promise<void> {
    const annotation = createScreenshotAnnotation(details.screenshotTarget, step);
    return this.enqueue(async () => {
      const screenshot = await this.captureScreenshot(annotation);
      const entry = this.stepEntry(step, stepIndex);
      entry.status = "passed";
      entry.screenshot = screenshot;
      if (details.healed) {
        entry.healed = true;
        entry.healedTarget = details.healedTarget;
      }
      await this.publish();
    });
  }

  stepFailed(step: GuideStep, stepIndex: number, detail: string): void {
    void this.enqueue(async () => {
      const screenshot = await this.captureScreenshot();
      const entry = this.stepEntry(step, stepIndex);
      entry.status = "failed";
      entry.detail = detail;
      entry.screenshot = screenshot;
      await this.publish();
    });
  }

  stepSkipped(step: GuideStep, stepIndex: number, detail = "Condition not met."): void {
    void this.enqueue(async () => {
      const entry = this.stepEntry(step, stepIndex);
      entry.status = "skipped";
      entry.detail = detail;
      await this.publish();
    });
  }

  completed(): Promise<string> {
    return this.enqueue(async () => {
      const accountedSteps = new Set(
        this.run.steps
          .filter((entry) => entry.status === "passed" || entry.status === "skipped")
          .map((entry) => entry.stepIndex),
      );
      const allPassed =
        this.run.totalSteps !== undefined && this.run.totalSteps > 0
          ? accountedSteps.size >= this.run.totalSteps
          : this.run.steps.length > 0 &&
            this.run.steps.every((entry) => entry.status === "passed" || entry.status === "skipped");
      this.run.status = allPassed ? "passed" : "failed";
      this.run.completedAt = new Date().toISOString();
      await this.captureCompletionScreenshot(allPassed);
      await this.publish();
    }).then(() => this.run.id);
  }

  exited(): Promise<string> {
    return this.enqueue(async () => {
      let allPassed = this.run.status === "passed";
      if (this.run.status === "running") {
        const accountedSteps = new Set(
          this.run.steps
            .filter((entry) => entry.status === "passed" || entry.status === "skipped")
            .map((entry) => entry.stepIndex),
        );
        allPassed =
          this.run.totalSteps !== undefined && this.run.totalSteps > 0
            ? accountedSteps.size >= this.run.totalSteps
            : this.run.steps.length > 0 &&
              this.run.steps.every((entry) => entry.status === "passed" || entry.status === "skipped");
        this.run.status = allPassed ? "passed" : "failed";
      }
      this.run.completedAt ??= new Date().toISOString();
      await this.captureCompletionScreenshot(allPassed);
      await this.publish();
    }).then(() => this.run.id);
  }

  getRunId(): string {
    return this.run.id;
  }

  flush(): Promise<string> {
    return this.pending.then(() => this.run.id);
  }

  private stepEntry(step: GuideStep, stepIndex: number): EvidenceStep {
    let entry = this.run.steps.find((item) => item.stepIndex === stepIndex);
    if (!entry) {
      entry = {
        stepId: step.id,
        stepIndex,
        status: "running",
        createdAt: new Date().toISOString(),
      };
      this.run.steps.push(entry);
    }
    entry.stepId = step.id;
    if ("setup" in step && step.setup) entry.setup = true;
    return entry;
  }

  private enqueue(operation: () => Promise<unknown>): Promise<void> {
    const next = this.pending.then(operation);
    // Keep the queue usable after a failed event, and resolve callers only after
    // their own operation has run.
    this.pending = next.catch(() => undefined);
    return this.pending.then(() => undefined);
  }

  private async publish(): Promise<void> {
    const snapshot = this.getRunSnapshot();
    try {
      await saveEvidenceRun(snapshot);
    } catch (error) {
      console.warn("4lothru could not save evidence locally.", error);
    }

    this.notifyViewer(snapshot);
    try {
      window.dispatchEvent(new CustomEvent("4lothru:evidence", { detail: { run: snapshot } }));
    } catch {
      // CustomEvent is unavailable in some non-browser test environments.
    }
  }

  private notifyViewer(run: EvidenceRun): void {
    if (typeof window === "undefined") return;
    const message = { type: "4lothru:evidence", run };
    const targetOrigin = this.options.viewerOrigin ?? "*";
    try {
      if (window.opener && window.opener !== window) {
        window.opener.postMessage(message, targetOrigin);
      }
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(message, targetOrigin);
      }
    } catch {
      // Ignore cross-origin messaging failures; local evidence is still saved.
    }
  }

  private async captureCompletionScreenshot(passed: boolean): Promise<void> {
    if (this.run.completionScreenshot) return;
    const screenshot = await this.captureScreenshot(createExitAnnotation(), {
      includeOverlay: true,
      outcome: passed ? "passed" : "failed",
    });
    if (screenshot) this.run.completionScreenshot = screenshot;
  }

  private async captureScreenshot(
    annotation?: ScreenshotAnnotation | null,
    options: { includeOverlay?: boolean; outcome?: "passed" | "failed" } = {},
  ): Promise<string | undefined> {
    if (!(this.options.evidenceEnabled ?? true) && !this.options.recordingEnabled) return undefined;
    try {
      const canvas = await html2canvas(document.body, {
        useCORS: true,
        logging: false,
        // Step evidence shows the application state, not the guide overlay. The
        // completion screen keeps the overlay so the final Exit screen is visible.
        ignoreElements: (element) =>
          options.includeOverlay
            ? false
            : element.classList?.contains("tg-root") ||
              element.classList?.contains("tg-viewer-root") ||
              false,
      });
      if (annotation) drawScreenshotAnnotation(canvas, annotation);
      if (options.outcome) drawCompletionOutcome(canvas, options.outcome === "passed");
      return canvas.toDataURL("image/jpeg", 0.72);
    } catch (error) {
      console.warn("4lothru could not capture a screenshot.", error);
      return undefined;
    }
  }
}

function createExitAnnotation(): ScreenshotAnnotation | null {
  if (typeof document === "undefined") return null;
  const button = document.querySelector<HTMLElement>(".tg-panel .tg-exit-btn");
  if (!button || typeof button.getBoundingClientRect !== "function") return null;
  const rect = button.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  return {
    rect: {
      x: rect.left + window.scrollX,
      y: rect.top + window.scrollY,
      width: rect.width,
      height: rect.height,
    },
    label: "Exit here",
  };
}
