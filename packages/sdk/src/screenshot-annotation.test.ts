import { afterEach, describe, expect, it, vi } from "vitest";
import type { GuideStep } from "../../guide-schema/src/index.js";
import {
  createScreenshotAnnotation,
  drawCompletionOutcome,
  drawScreenshotAnnotation,
} from "./screenshot-annotation.js";

describe("screenshot annotations", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("captures the target rectangle and the entered value", () => {
    const input = document.createElement("input");
    input.value = "1000";
    document.body.appendChild(input);
    vi.spyOn(input, "getBoundingClientRect").mockReturnValue({
      left: 10,
      top: 20,
      width: 120,
      height: 36,
      right: 130,
      bottom: 56,
      x: 10,
      y: 20,
      toJSON: () => ({}),
    } as DOMRect);
    const step = {
      id: "amount",
      target: { label: "Amount" },
      action: "input",
      value: "1000",
      instruction: "Enter 1000.",
    } as GuideStep;

    const annotation = createScreenshotAnnotation(input, step);

    expect(annotation).toEqual({
      rect: { x: 10, y: 20, width: 120, height: 36 },
      label: "Input: 1000",
    });
  });

  it("labels click, select, and verify targets", () => {
    const element = document.createElement("button");
    const rect = {
      left: 0,
      top: 0,
      width: 80,
      height: 30,
      right: 80,
      bottom: 30,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect;
    vi.spyOn(element, "getBoundingClientRect").mockReturnValue(rect);

    expect(
      createScreenshotAnnotation(element, { id: "go", action: "click" } as GuideStep)?.label,
    ).toBe("Click here");
    expect(
      createScreenshotAnnotation(element, { id: "check", action: "verify" } as GuideStep)?.label,
    ).toBe("Verify here");
  });

  it("draws the arrow and label onto a canvas", () => {
    const fillText = vi.fn();
    const context = {
      lineCap: "",
      lineJoin: "",
      lineWidth: 1,
      strokeStyle: "",
      fillStyle: "",
      font: "",
      textBaseline: "",
      setTransform: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      setLineDash: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      arcTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      fillText,
      measureText: vi.fn(() => ({ width: 80 })),
    };
    const canvas = {
      width: 400,
      height: 300,
      getContext: vi.fn(() => context),
    } as unknown as HTMLCanvasElement;

    drawScreenshotAnnotation(canvas, {
      rect: { x: 20, y: 30, width: 100, height: 40 },
      label: "Click here",
    });

    expect(context.setTransform).toHaveBeenCalledWith(1, 0, 0, 1, 0, 0);
    expect(context.lineTo).toHaveBeenCalled();
    expect(fillText).toHaveBeenCalledWith("Click here", expect.any(Number), expect.any(Number));
  });

  it("draws a big green checkmark in the center for a passed run", () => {
    const strokedColors: string[] = [];
    const context = {
      lineCap: "",
      lineJoin: "",
      lineWidth: 1,
      strokeStyle: "",
      fillStyle: "",
      save: vi.fn(),
      restore: vi.fn(),
      setTransform: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(function (this: { strokeStyle: string }) {
        strokedColors.push(this.strokeStyle);
      }),
    };
    const canvas = {
      width: 1280,
      height: 720,
      getContext: vi.fn(() => context),
    } as unknown as HTMLCanvasElement;

    drawCompletionOutcome(canvas, true);

    expect(context.setTransform).toHaveBeenCalledWith(1, 0, 0, 1, 0, 0);
    expect(context.arc).toHaveBeenCalledWith(640, 360, expect.any(Number), 0, Math.PI * 2);
    expect(strokedColors).toContain("#16a34a");
    expect(strokedColors).not.toContain("#dc2626");
    expect(context.lineTo).toHaveBeenCalledTimes(2);
  });

  it("draws a big red X in the center for a failed run", () => {
    const strokedColors: string[] = [];
    const context = {
      lineCap: "",
      lineJoin: "",
      lineWidth: 1,
      strokeStyle: "",
      fillStyle: "",
      save: vi.fn(),
      restore: vi.fn(),
      setTransform: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(function (this: { strokeStyle: string }) {
        strokedColors.push(this.strokeStyle);
      }),
    };
    const canvas = {
      width: 1280,
      height: 720,
      getContext: vi.fn(() => context),
    } as unknown as HTMLCanvasElement;

    drawCompletionOutcome(canvas, false);

    expect(context.arc).toHaveBeenCalledWith(640, 360, expect.any(Number), 0, Math.PI * 2);
    expect(strokedColors).toContain("#dc2626");
    expect(strokedColors).not.toContain("#16a34a");
    expect(context.moveTo).toHaveBeenCalledTimes(2);
    expect(context.lineTo).toHaveBeenCalledTimes(2);
  });
});
