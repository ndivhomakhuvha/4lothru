import type { GuideStep, Target } from "../../guide-schema/src/index.js";

type RecordedStep = Extract<GuideStep, { action: "click" | "input" | "select" }>;

export interface RecorderOptions {
  id: string;
  title: string;
  application: string;
  release: string;
  startUrl?: string;
  ignoreSelector?: string;
}

export interface Recording {
  id: string;
  title: string;
  application: string;
  release: string;
  start: { url: string };
  steps: RecordedStep[];
}

export interface RecordingHandle {
  readonly recording: Recording;
  stop: () => Recording;
  toYaml: () => string;
  download: (filename?: string) => void;
}

function quote(value: string): string {
  return JSON.stringify(value);
}

function normalizeText(value: string | null | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ");
}

function cssEscape(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") return CSS.escape(value);
  return value.replace(/([^\w-])/g, "\\$1");
}

function targetFor(element: HTMLElement): Target {
  const testId = element.getAttribute("data-testid");
  if (testId) return { testId };

  const ariaLabel = normalizeText(element.getAttribute("aria-label"));
  if (ariaLabel) {
    if (element instanceof HTMLSelectElement) return { role: "combobox", name: ariaLabel };
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      return { role: "textbox", name: ariaLabel };
    }
  }

  const label =
    element.id &&
    (element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement)
      ? document.querySelector<HTMLLabelElement>(`label[for="${cssEscape(element.id)}"]`)
      : null;
  if (label && normalizeText(label.textContent)) return { label: normalizeText(label.textContent) };

  if (element.id) return { selector: `#${cssEscape(element.id)}` };

  if (element instanceof HTMLButtonElement) {
    return { role: "button", name: normalizeText(element.textContent) || element.getAttribute("aria-label") || "button" };
  }
  if (element instanceof HTMLAnchorElement) {
    return { role: "link", name: normalizeText(element.textContent) || element.getAttribute("aria-label") || "link" };
  }

  const text = normalizeText(element.textContent);
  if (text) return { text };
  return { selector: element.tagName.toLowerCase() };
}

function targetName(target: Target): string {
  return target.testId ?? target.label ?? target.text ?? target.name ?? target.selector ?? "element";
}

function stepYaml(step: RecordedStep, index: number): string[] {
  const lines = [
    `  - id: ${quote(step.id)}`,
    `    action: ${step.action}`,
    "    target:",
  ];
  const target = step.target;
  for (const key of ["testId", "role", "name", "label", "text", "selector"] as const) {
    const value = target[key];
    if (value) lines.push(`      ${key}: ${quote(value)}`);
  }
  if (step.action !== "click") lines.push(`    value: ${quote(step.value)}`);
  lines.push(`    instruction: ${quote(step.instruction)}`);
  if (index < 0) lines.push("");
  return lines;
}

function recordingYaml(recording: Recording): string {
  const lines = [
    `id: ${quote(recording.id)}`,
    `title: ${quote(recording.title)}`,
    `application: ${quote(recording.application)}`,
    `release: ${quote(recording.release)}`,
    "",
    "start:",
    `  url: ${quote(recording.start.url)}`,
    "",
    "steps:",
  ];
  recording.steps.forEach((step, index) => lines.push(...stepYaml(step, index)));
  return `${lines.join("\n")}\n`;
}

function downloadText(text: string, filename: string): void {
  const blob = new Blob([text], { type: "application/yaml" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function startRecording(options: RecorderOptions): RecordingHandle {
  const recording: Recording = {
    id: options.id,
    title: options.title,
    application: options.application,
    release: options.release,
    start: { url: options.startUrl ?? `${window.location.origin}${window.location.pathname}` },
    steps: [],
  };
  const ignoreSelector = options.ignoreSelector ?? "[data-trail-recorder-ignore]";
  let stopped = false;
  let stepNumber = 0;
  const inputSteps = new WeakMap<Element, Extract<RecordedStep, { action: "input" | "select" }>>();

  const record = (event: Event): void => {
    if (stopped) return;
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.closest(ignoreSelector)) return;

    const element = target.closest("button, a, input, select, textarea");
    if (!(element instanceof HTMLElement)) return;
    if (element instanceof HTMLInputElement && element.type === "password") return;
    const resolvedTarget = targetFor(element);
    const name = targetName(resolvedTarget);
    const id = `step-${++stepNumber}`;

    if (event.type === "click") {
      if (!(element instanceof HTMLButtonElement || element instanceof HTMLAnchorElement)) return;
      recording.steps.push({
        id,
        action: "click",
        target: resolvedTarget,
        instruction: `Click ${name}.`,
      });
      return;
    }

    if (element instanceof HTMLSelectElement) {
      const previous = inputSteps.get(element);
      if (previous?.action === "select") {
        previous.value = element.value;
        previous.instruction = `Select ${element.value || name}.`;
      } else {
        const step = {
          id,
          action: "select" as const,
          target: resolvedTarget,
          value: element.value,
          instruction: `Select ${element.value || name}.`,
        };
        inputSteps.set(element, step);
        recording.steps.push(step);
      }
      return;
    }

    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      const previous = inputSteps.get(element);
      if (previous?.action === "input") {
        previous.value = element.value;
        previous.instruction = `Enter ${element.value || "the required value"} in ${name}.`;
      } else {
        const step = {
          id,
          action: "input" as const,
          target: resolvedTarget,
          value: element.value,
          instruction: `Enter ${element.value || "the required value"} in ${name}.`,
        };
        inputSteps.set(element, step);
        recording.steps.push(step);
      }
    }
  };

  document.addEventListener("click", record, true);
  document.addEventListener("change", record, true);
  document.addEventListener("input", record, true);

  const stop = (): Recording => {
    if (stopped) return recording;
    stopped = true;
    document.removeEventListener("click", record, true);
    document.removeEventListener("change", record, true);
    document.removeEventListener("input", record, true);
    return recording;
  };

  return {
    recording,
    stop,
    toYaml: () => recordingYaml(recording),
    download: (filename = `${recording.id}.yaml`) => downloadText(recordingYaml(recording), filename),
  };
}
