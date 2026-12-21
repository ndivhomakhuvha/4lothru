import type { GuideStep } from "../../guide-schema/src/index.js";

export interface ScreenshotAnnotation {
  /** Target rectangle in document coordinates (already including scroll offset). */
  rect: { x: number; y: number; width: number; height: number };
  label: string;
}

function readValue(element: HTMLElement): string {
  if (typeof HTMLSelectElement !== "undefined" && element instanceof HTMLSelectElement) {
    const selected = element.selectedOptions?.[0];
    return (selected?.textContent ?? selected?.value ?? element.value ?? "").trim();
  }
  if (
    (typeof HTMLInputElement !== "undefined" && element instanceof HTMLInputElement) ||
    (typeof HTMLTextAreaElement !== "undefined" && element instanceof HTMLTextAreaElement)
  ) {
    return element.value ?? "";
  }
  if ("value" in element && typeof (element as { value?: unknown }).value === "string") {
    return (element as { value: string }).value;
  }
  return "";
}

function annotationLabel(step: GuideStep, element: HTMLElement): string {
  if (step.action === "click") return "Click here";
  if (step.action === "input") {
    const value = readValue(element) || ("value" in step ? step.value : "");
    return value ? `Input: ${value}` : "Input here";
  }
  if (step.action === "select") {
    const value = readValue(element) || ("value" in step ? step.value : "");
    return value ? `Select: ${value}` : "Select here";
  }
  if (step.action === "verify") return "Verify here";
  return step.action.charAt(0).toUpperCase() + step.action.slice(1);
}

/** Captures the target's position and a human label synchronously, before the UI advances. */
export function createScreenshotAnnotation(
  element: HTMLElement | null | undefined,
  step: GuideStep,
): ScreenshotAnnotation | null {
  if (!element || typeof element.getBoundingClientRect !== "function") return null;
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  return {
    rect: {
      x: rect.left + window.scrollX,
      y: rect.top + window.scrollY,
      width: rect.width,
      height: rect.height,
    },
    label: annotationLabel(step, element),
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function roundedRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + width, y, x + width, y + height, r);
  context.arcTo(x + width, y + height, x, y + height, r);
  context.arcTo(x, y + height, x, y, r);
  context.arcTo(x, y, x + width, y, r);
  context.closePath();
}

/** Draws an arrow, target outline, and action/value label onto a captured screenshot canvas. */
export function drawScreenshotAnnotation(
  canvas: HTMLCanvasElement,
  annotation: ScreenshotAnnotation,
): void {
  if (typeof canvas.getContext !== "function" || canvas.width <= 0 || canvas.height <= 0) return;
  const context = canvas.getContext("2d");
  if (!context) return;
  // html2canvas leaves its device-pixel-ratio scale transform on the context.
  // Annotation coordinates below are already in canvas pixels, so reset it.
  context.setTransform(1, 0, 0, 1, 0, 0);

  const body = document.body;
  const documentElement = document.documentElement;
  const documentWidth = Math.max(
    body?.scrollWidth ?? 0,
    documentElement?.scrollWidth ?? 0,
    body?.offsetWidth ?? 0,
    documentElement?.offsetWidth ?? 0,
    body?.clientWidth ?? 0,
    documentElement?.clientWidth ?? 0,
    1,
  );
  const documentHeight = Math.max(
    body?.scrollHeight ?? 0,
    documentElement?.scrollHeight ?? 0,
    body?.offsetHeight ?? 0,
    documentElement?.offsetHeight ?? 0,
    body?.clientHeight ?? 0,
    documentElement?.clientHeight ?? 0,
    1,
  );
  const scaleX = canvas.width / documentWidth;
  const scaleY = canvas.height / documentHeight;
  const unit = Math.max(1, Math.min(scaleX, scaleY));

  const target = {
    left: annotation.rect.x * scaleX,
    top: annotation.rect.y * scaleY,
    right: (annotation.rect.x + annotation.rect.width) * scaleX,
    bottom: (annotation.rect.y + annotation.rect.height) * scaleY,
    width: annotation.rect.width * scaleX,
    height: annotation.rect.height * scaleY,
  };
  const centerX = target.left + target.width / 2;
  const centerY = target.top + target.height / 2;
  const arrowLength = 70 * unit;
  const edgeGap = 4 * unit;

  let tipX = centerX;
  let tipY = target.top;
  let startX = centerX + Math.max(30 * unit, target.width * 0.15);
  let startY = tipY - arrowLength;
  if (target.top < arrowLength + 24 * unit) {
    if (canvas.height - target.bottom > arrowLength + 24 * unit) {
      tipY = target.bottom + edgeGap;
      startY = Math.min(canvas.height - 10 * unit, tipY + arrowLength);
      startX = centerX + Math.max(30 * unit, target.width * 0.15);
    } else {
      tipX = target.right + edgeGap;
      tipY = centerY;
      startX = Math.min(canvas.width - 10 * unit, tipX + arrowLength);
      startY = centerY - Math.max(18 * unit, target.height * 0.2);
    }
  } else {
    tipY = target.top - edgeGap;
    startY = Math.max(10 * unit, tipY - arrowLength);
  }
  startX = clamp(startX, 10 * unit, canvas.width - 10 * unit);
  startY = clamp(startY, 10 * unit, canvas.height - 10 * unit);

  context.save();
  context.lineCap = "round";
  context.lineJoin = "round";

  context.setLineDash([8 * unit, 6 * unit]);
  context.lineWidth = 3 * unit;
  context.strokeStyle = "rgba(255, 59, 48, 0.95)";
  roundedRect(
    context,
    target.left - 5 * unit,
    target.top - 5 * unit,
    target.width + 10 * unit,
    target.height + 10 * unit,
    6 * unit,
  );
  context.stroke();
  context.setLineDash([]);

  const drawArrow = (color: string, width: number): void => {
    context.strokeStyle = color;
    context.fillStyle = color;
    context.lineWidth = width;
    context.beginPath();
    context.moveTo(startX, startY);
    context.lineTo(tipX, tipY);
    context.stroke();

    const angle = Math.atan2(tipY - startY, tipX - startX);
    const headLength = 20 * unit;
    context.beginPath();
    context.moveTo(tipX, tipY);
    context.lineTo(
      tipX - Math.cos(angle - Math.PI / 6) * headLength,
      tipY - Math.sin(angle - Math.PI / 6) * headLength,
    );
    context.lineTo(
      tipX - Math.cos(angle + Math.PI / 6) * headLength,
      tipY - Math.sin(angle + Math.PI / 6) * headLength,
    );
    context.closePath();
    context.fill();
  };
  drawArrow("rgba(255, 255, 255, 0.95)", 8 * unit);
  drawArrow("#ff3b30", 4.5 * unit);

  const fontSize = 16 * unit;
  context.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
  const textWidth = context.measureText(annotation.label).width;
  const paddingX = 10 * unit;
  const paddingY = 6 * unit;
  const boxWidth = textWidth + paddingX * 2;
  const boxHeight = fontSize + paddingY * 2;
  const boxX = clamp(startX - boxWidth / 2, 6 * unit, canvas.width - boxWidth - 6 * unit);
  const boxY =
    startY < canvas.height / 2
      ? clamp(startY - boxHeight - 14 * unit, 6 * unit, canvas.height - boxHeight - 6 * unit)
      : clamp(startY + 14 * unit, 6 * unit, canvas.height - boxHeight - 6 * unit);

  roundedRect(context, boxX, boxY, boxWidth, boxHeight, 8 * unit);
  context.fillStyle = "rgba(17, 19, 26, 0.94)";
  context.fill();
  context.strokeStyle = "#ff3b30";
  context.lineWidth = 2 * unit;
  context.stroke();

  context.fillStyle = "#ffffff";
  context.textBaseline = "top";
  context.fillText(annotation.label, boxX + paddingX, boxY + paddingY);
  context.restore();
}

/** Draws a large pass (green check) or fail (red X) mark in the center of a completion screenshot. */
export function drawCompletionOutcome(canvas: HTMLCanvasElement, passed: boolean): void {
  if (typeof canvas.getContext !== "function" || canvas.width <= 0 || canvas.height <= 0) return;
  const context = canvas.getContext("2d");
  if (!context) return;
  // The canvas may still carry html2canvas's devicePixelRatio transform.
  context.setTransform(1, 0, 0, 1, 0, 0);

  const unit = Math.max(1, Math.min(canvas.width, canvas.height) / 720);
  const centerX = canvas.width / 2;
  const centerY = canvas.height / 2;
  const radius = 110 * unit;
  const color = passed ? "#16a34a" : "#dc2626";

  context.save();
  context.beginPath();
  context.arc(centerX, centerY, radius, 0, Math.PI * 2);
  context.fillStyle = "rgba(255, 255, 255, 0.94)";
  context.fill();
  context.lineWidth = 8 * unit;
  context.strokeStyle = color;
  context.stroke();

  context.beginPath();
  context.lineCap = "round";
  context.lineJoin = "round";
  context.lineWidth = 22 * unit;
  context.strokeStyle = color;
  if (passed) {
    context.moveTo(centerX - 52 * unit, centerY + 4 * unit);
    context.lineTo(centerX - 14 * unit, centerY + 42 * unit);
    context.lineTo(centerX + 58 * unit, centerY - 38 * unit);
  } else {
    context.moveTo(centerX - 44 * unit, centerY - 44 * unit);
    context.lineTo(centerX + 44 * unit, centerY + 44 * unit);
    context.moveTo(centerX + 44 * unit, centerY - 44 * unit);
    context.lineTo(centerX - 44 * unit, centerY + 44 * unit);
  }
  context.stroke();
  context.restore();
}
