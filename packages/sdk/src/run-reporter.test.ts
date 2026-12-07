import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import html2canvas from "html2canvas-pro";
import type { GuideStep } from "../../guide-schema/src/index.js";
import { RunReporter } from "./run-reporter.js";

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
  const events: Array<Record<string, unknown>> = [];
  const headers: Array<Record<string, string>> = [];

  beforeEach(() => {
    events.length = 0;
    headers.length = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        headers.push((init?.headers ?? {}) as Record<string, string>);
        const url = String(input);
        if (url === "http://api.test/runs") {
          return {
            ok: true,
            status: 201,
            json: async () => ({ id: "run-1" }),
          } as Response;
        }
        events.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return { ok: true, status: 204 } as Response;
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.mocked(html2canvas).mockReset();
  });

  it("sends the final step pass before completed when screenshot capture is slow", async () => {
    const canvas = deferred<HTMLCanvasElement>();
    vi.mocked(html2canvas).mockReturnValue(canvas.promise as ReturnType<typeof html2canvas>);

    const reporter = new RunReporter({
      apiUrl: "http://api.test",
      guideId: "create-farm",
      release: "2026.06.12",
      totalSteps: 1,
      recordingEnabled: true,
    });

    const passing = reporter.stepPassed(step, 0);
    const completion = reporter.completed();

    await vi.waitFor(() => expect(html2canvas).toHaveBeenCalled());
    canvas.resolve({ toDataURL: () => "data:image/jpeg;base64,abc" } as HTMLCanvasElement);
    await Promise.all([passing, completion]);

    expect(events.map((event) => event.type)).toEqual(["step-passed", "completed"]);
    expect(events[0]).toMatchObject({ screenshot: "data:image/jpeg;base64,abc" });
  });

  it("sends the workspace API key on run creation and events", async () => {
    const reporter = new RunReporter({
      apiUrl: "http://api.test",
      guideId: "create-farm",
      release: "2026.06.12",
      totalSteps: 1,
      recordingEnabled: false,
      apiKey: "4l_test",
    });

    await reporter.completed();

    expect(headers).toHaveLength(2);
    for (const header of headers) expect(header["x-4lothru-key"]).toBe("4l_test");
  });
});
