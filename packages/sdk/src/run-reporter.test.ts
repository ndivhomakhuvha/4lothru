import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import html2canvas from "html2canvas-pro";
import type { GuideStep } from "../../guide-schema/src/index.js";
import { RunReporter } from "./run-reporter.js";
import { getEvidenceRun, resetMemoryEvidenceStore } from "./evidence-store.js";

vi.mock("html2canvas-pro", () => ({ default: vi.fn() }));

const step = { id: "verify-farm" } as GuideStep;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe("RunReporter", () => {
  beforeEach(() => {
    resetMemoryEvidenceStore();
    vi.mocked(html2canvas).mockResolvedValue({
      toDataURL: () => "data:image/jpeg;base64,abc",
    } as unknown as HTMLCanvasElement);
  });

  afterEach(() => {
    vi.mocked(html2canvas).mockReset();
  });

  it("captures a screenshot before marking the run complete", async () => {
    const canvas = deferred<HTMLCanvasElement>();
    vi.mocked(html2canvas).mockReturnValue(canvas.promise as ReturnType<typeof html2canvas>);

    const reporter = new RunReporter({
      guideId: "create-farm",
      release: "2026.06.12",
      totalSteps: 1,
      recordingEnabled: true,
      evidenceEnabled: true,
    });

    const passing = reporter.stepPassed(step, 0);
    const completion = reporter.completed();

    await vi.waitFor(() => expect(html2canvas).toHaveBeenCalled());
    canvas.resolve({ toDataURL: () => "data:image/jpeg;base64,abc" } as HTMLCanvasElement);
    await Promise.all([passing, completion]);

    const saved = await getEvidenceRun(reporter.getRunId());
    expect(saved?.status).toBe("passed");
    expect(saved?.steps[0]).toMatchObject({
      stepId: "verify-farm",
      status: "passed",
      screenshot: "data:image/jpeg;base64,abc",
    });
  });

  it("stores feature, ticket, and self-healed step details locally", async () => {
    const reporter = new RunReporter({
      guideId: "PAY-1245",
      release: "2026.08.26",
      totalSteps: 1,
      recordingEnabled: true,
      evidenceEnabled: true,
      title: "Create a Payment",
      feature: "Payments",
      ticket: { id: "PAY-1245", url: "https://jira.example.com/browse/PAY-1245" },
    });

    await reporter.stepPassed(step, 0, { healed: true, healedTarget: { label: "Payment amount" } });
    await reporter.completed();

    const saved = await getEvidenceRun(reporter.getRunId());
    expect(saved).toMatchObject({
      feature: "Payments",
      ticket: { url: "https://jira.example.com/browse/PAY-1245" },
      status: "passed",
    });
    expect(saved?.steps[0]).toMatchObject({
      healed: true,
      healedTarget: { label: "Payment amount" },
    });
  });

  it("skips screenshots when evidence capture is disabled", async () => {
    const reporter = new RunReporter({
      guideId: "create-farm",
      release: "2026.06.12",
      totalSteps: 1,
      recordingEnabled: false,
      evidenceEnabled: false,
    });

    await reporter.stepPassed(step, 0);
    await reporter.completed();

    expect(html2canvas).not.toHaveBeenCalled();
    const saved = await getEvidenceRun(reporter.getRunId());
    expect(saved?.steps[0]?.screenshot).toBeUndefined();
  });

  it("marks the run passed when exiting after the final completed step", async () => {
    const reporter = new RunReporter({
      guideId: "create-farm",
      release: "2026.06.12",
      totalSteps: 1,
      recordingEnabled: true,
      evidenceEnabled: true,
    });

    await reporter.stepPassed(step, 0);
    await reporter.exited();

    const saved = await getEvidenceRun(reporter.getRunId());
    expect(saved?.status).toBe("passed");
    expect(saved?.steps[0]?.screenshot).toBe("data:image/jpeg;base64,abc");
  });

  it("captures the completion and Exit screen with the overlay visible", async () => {
    const overlay = document.createElement("div");
    overlay.className = "tg-root";
    const panel = document.createElement("div");
    panel.className = "tg-panel";
    const exit = document.createElement("button");
    exit.className = "tg-exit-btn";
    exit.textContent = "Exit";
    panel.appendChild(exit);
    overlay.appendChild(panel);
    document.body.appendChild(overlay);

    const reporter = new RunReporter({
      guideId: "PAY-1245",
      release: "2026.08.26",
      totalSteps: 1,
      recordingEnabled: false,
      evidenceEnabled: true,
    });

    await reporter.stepPassed(step, 0);
    await reporter.completed();

    const saved = await getEvidenceRun(reporter.getRunId());
    expect(saved?.completionScreenshot).toBe("data:image/jpeg;base64,abc");
    expect(html2canvas).toHaveBeenCalledTimes(2);
    const ignoreElements = vi.mocked(html2canvas).mock.calls[1]?.[1]?.ignoreElements;
    expect(ignoreElements?.(overlay)).toBe(false);
    expect(saved?.steps).toHaveLength(1);
    overlay.remove();
  });

  it("captures the exit screen when exiting after completing the final step", async () => {
    const reporter = new RunReporter({
      guideId: "create-farm",
      release: "2026.06.12",
      totalSteps: 1,
      recordingEnabled: false,
      evidenceEnabled: true,
    });

    await reporter.stepPassed(step, 0);
    await reporter.exited();

    const saved = await getEvidenceRun(reporter.getRunId());
    expect(saved?.status).toBe("passed");
    expect(saved?.completionScreenshot).toBe("data:image/jpeg;base64,abc");
  });

  it("captures a completion screenshot with failure state when exiting a failed run", async () => {
    const reporter = new RunReporter({
      guideId: "create-farm",
      release: "2026.06.12",
      totalSteps: 2,
      recordingEnabled: false,
      evidenceEnabled: true,
    });

    await reporter.stepPassed(step, 0);
    await reporter.exited();

    const saved = await getEvidenceRun(reporter.getRunId());
    expect(saved?.status).toBe("failed");
    expect(saved?.completionScreenshot).toBe("data:image/jpeg;base64,abc");
  });

  it("captures target annotation geometry synchronously when a step passes", async () => {
    const target = document.createElement("button");
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue({
      left: 10,
      top: 20,
      width: 100,
      height: 30,
      right: 110,
      bottom: 50,
      x: 10,
      y: 20,
      toJSON: () => ({}),
    } as DOMRect);
    const reporter = new RunReporter({
      guideId: "create-farm",
      release: "2026.06.12",
      totalSteps: 1,
      recordingEnabled: true,
      evidenceEnabled: true,
    });

    await reporter.stepPassed({ id: "go", action: "click" } as GuideStep, 0, { screenshotTarget: target });
    await reporter.completed();

    expect(html2canvas).toHaveBeenCalled();
    const saved = await getEvidenceRun(reporter.getRunId());
    expect(saved?.steps[0]?.screenshot).toBe("data:image/jpeg;base64,abc");
  });
});
