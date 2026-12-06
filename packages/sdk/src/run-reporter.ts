import html2canvas from "html2canvas-pro";
import type { GuideStep } from "../../guide-schema/src/index.js";

export interface RunReporterOptions {
  apiUrl: string;
  guideId: string;
  release: string;
  totalSteps: number;
  recordingEnabled: boolean;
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
    void this.send({ type: "step-started", stepId: step.id, stepIndex });
  }

  async stepPassed(step: GuideStep, stepIndex: number): Promise<void> {
    const screenshot = this.options.recordingEnabled ? await this.captureScreenshot() : undefined;
    void this.send({ type: "step-passed", stepId: step.id, stepIndex, screenshot });
  }

  stepFailed(step: GuideStep, stepIndex: number, detail: string): void {
    void this.send({ type: "step-failed", stepId: step.id, stepIndex, detail });
  }

  completed(): Promise<string | null> {
    return this.send({ type: "completed" });
  }

  exited(): Promise<string | null> {
    return this.send({ type: "exited" });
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
        headers: { "Content-Type": "application/json" },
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

  private async send(event: Record<string, unknown>): Promise<string | null> {
    const operation = this.pending.then(async () => {
      const runId = await this.ready;
      if (!runId) return null;
      try {
        await fetch(`${this.options.apiUrl}/runs/${encodeURIComponent(runId)}/events`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(event),
        });
        return runId;
      } catch (error) {
        console.warn("4lothru run event could not be saved.", error);
        return runId;
      }
    });
    this.pending = operation.catch(() => undefined);
    return operation;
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
