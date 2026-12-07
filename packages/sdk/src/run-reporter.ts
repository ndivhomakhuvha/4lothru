import html2canvas from "html2canvas-pro";
import type { GuideStep } from "../../guide-schema/src/index.js";

export interface RunReporterOptions {
  apiUrl: string;
  guideId: string;
  release: string;
  totalSteps: number;
  recordingEnabled: boolean;
  apiKey?: string;
}

export class RunReporter {
  private readonly options: RunReporterOptions;
  private readonly ready: Promise<string | null>;
  private pending: Promise<unknown> = Promise.resolve();

  constructor(options: RunReporterOptions) {
    this.options = options;
    this.ready = this.createRun();
  }

  stepStarted(step: GuideStep, stepIndex: number): void {
    void this.enqueue(() => this.post({ type: "step-started", stepId: step.id, stepIndex }));
  }

  stepPassed(step: GuideStep, stepIndex: number): Promise<void> {
    // Capture the screenshot inside the queue so `completed` cannot overtake the
    // final step-passed event. Otherwise the server sees "completed" first and
    // marks the run failed because the last step has not been recorded yet.
    return this.enqueue(async () => {
      const screenshot = this.options.recordingEnabled ? await this.captureScreenshot() : undefined;
      await this.post({ type: "step-passed", stepId: step.id, stepIndex, screenshot });
    });
  }

  stepFailed(step: GuideStep, stepIndex: number, detail: string): void {
    void this.enqueue(() => this.post({ type: "step-failed", stepId: step.id, stepIndex, detail }));
  }

  completed(): Promise<string | null> {
    return this.enqueue(() => this.post({ type: "completed" })).then(() => this.ready);
  }

  exited(): Promise<string | null> {
    return this.enqueue(() => this.post({ type: "exited" })).then(() => this.ready);
  }

  getRunId(): Promise<string | null> {
    return this.ready;
  }

  flush(): Promise<string | null> {
    return this.pending.then(() => this.ready);
  }

  private async createRun(): Promise<string | null> {
    try {
      const response = await fetch(`${this.options.apiUrl}/runs`, {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify({
          guideId: this.options.guideId,
          release: this.options.release,
          totalSteps: this.options.totalSteps,
          recordingEnabled: this.options.recordingEnabled,
          url: window.location.href,
        }),
      });
      if (!response.ok) throw new Error(`Run creation failed with ${response.status}.`);
      const result = (await response.json()) as { id?: string };
      return result.id ?? null;
    } catch (error) {
      console.warn("4lothru run reporting is unavailable.", error);
      return null;
    }
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (this.options.apiKey) headers["x-4lothru-key"] = this.options.apiKey;
    return headers;
  }

  private enqueue(operation: () => Promise<unknown>): Promise<void> {
    const next = this.pending.then(operation);
    // Keep the queue usable after a failed event, and resolve callers only after
    // their own operation has run.
    this.pending = next.catch(() => undefined);
    return this.pending.then(() => undefined);
  }

  private async post(event: Record<string, unknown>): Promise<string | null> {
    const runId = await this.ready;
    if (!runId) return null;
    try {
      await fetch(`${this.options.apiUrl}/runs/${encodeURIComponent(runId)}/events`, {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify(event),
      });
      return runId;
    } catch (error) {
      console.warn("4lothru run event could not be saved.", error);
      return runId;
    }
  }

  private async captureScreenshot(): Promise<string | undefined> {
    try {
      const canvas = await html2canvas(document.body, { useCORS: true, logging: false });
      return canvas.toDataURL("image/jpeg", 0.72);
    } catch (error) {
      console.warn("4lothru could not capture a screenshot.", error);
      return undefined;
    }
  }
}
