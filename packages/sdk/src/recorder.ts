import type { GuideStep, GuideTicket, Target, TargetFingerprint } from "../../guide-schema/src/index.js";

type RecordedStep = Extract<GuideStep, { action: "click" | "input" | "select" }>;

export interface RecorderOptions {
  id: string;
  title: string;
  application: string;
  release: string;
  startUrl?: string;
  /** Optional feature name used to group recorded evidence. */
  feature?: string;
  /** Optional ticket link for the feature being recorded. */
  ticket?: GuideTicket;
  ignoreSelector?: string;
  /** Called whenever a step is added or updated. */
  onChange?: (recording: Recording) => void;
  /** Resume an existing recording (used across page navigations). */
  initialRecording?: Recording;
  /** Start paused so prerequisite work (login, navigation) is not captured. */
  startPaused?: boolean;
}

export interface Recording {
  id: string;
  title: string;
  application: string;
  release: string;
  feature?: string;
  ticket?: GuideTicket;
  start: { url: string };
  steps: RecordedStep[];
}

export interface RecordingHandle {
  readonly recording: Recording;
  stop: () => Recording;
  pause: () => void;
  resume: () => void;
  isPaused: () => boolean;
  undoLastStep: () => void;
  toYaml: () => string;
  toJson: () => string;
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

function elementPath(element: HTMLElement): string {
  const parts: string[] = [];
  let current: HTMLElement | null = element;
  let depth = 0;
  while (current && current !== document.body && depth < 5) {
    const node: HTMLElement = current;
    const tag = node.tagName.toLowerCase();
    const parent: HTMLElement | null = node.parentElement;
    let part = tag;
    if (parent) {
      const siblings = Array.from(parent.children).filter((child) => child.tagName === node.tagName);
      if (siblings.length > 1) part += `:nth-of-type(${siblings.indexOf(node) + 1})`;
    }
    parts.unshift(part);
    current = parent;
    depth += 1;
  }
  return parts.join(" > ");
}

function labelTextFor(element: HTMLElement): string {
  if (!(element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement)) {
    return "";
  }
  if (element.id) {
    const label = document.querySelector<HTMLLabelElement>(`label[for="${cssEscape(element.id)}"]`);
    if (label) return normalizeText(label.textContent);
  }
  const parentLabel = element.closest("label");
  if (parentLabel) {
    const clone = parentLabel.cloneNode(true) as HTMLElement;
    clone.querySelectorAll("input, select, textarea").forEach((node) => node.remove());
    return normalizeText(clone.textContent);
  }
  return "";
}

function implicitRole(element: HTMLElement): string | undefined {
  if (element instanceof HTMLSelectElement) return "combobox";
  if (element instanceof HTMLTextAreaElement) return "textbox";
  if (element instanceof HTMLButtonElement) return "button";
  if (element instanceof HTMLAnchorElement) return "link";
  if (element instanceof HTMLInputElement) {
    if (element.type === "submit" || element.type === "button" || element.type === "reset") return "button";
    if (element.type === "checkbox") return "checkbox";
    if (element.type === "radio") return "radio";
    return "textbox";
  }
  return element.getAttribute("role") ?? undefined;
}

function fingerprintFor(element: HTMLElement): TargetFingerprint {
  const ownText = normalizeText(element.textContent);
  const parentText = normalizeText(element.parentElement?.textContent);
  const ariaLabel = normalizeText(element.getAttribute("aria-label"));
  const labelText = labelTextFor(element);
  const placeholder = normalizeText(element.getAttribute("placeholder"));
  const classes = Array.from(element.classList).slice(0, 12);
  const fingerprint: TargetFingerprint = {
    tag: element.tagName.toLowerCase(),
  };
  if (element instanceof HTMLInputElement && element.type) fingerprint.type = element.type;
  const role = implicitRole(element);
  if (role) fingerprint.role = role;
  if (element.id) fingerprint.id = element.id;
  const name = normalizeText(element.getAttribute("name"));
  if (name) fingerprint.name = name;
  if (placeholder) fingerprint.placeholder = placeholder;
  if (ariaLabel) fingerprint.ariaLabel = ariaLabel;
  if (labelText) fingerprint.label = labelText;
  if (ownText) fingerprint.text = ownText.slice(0, 120);
  if (parentText && parentText !== ownText) fingerprint.nearbyText = parentText.slice(0, 160);
  if (classes.length > 0) fingerprint.classes = classes;
  const path = elementPath(element);
  if (path) fingerprint.path = path;
  return fingerprint;
}

function targetFor(element: HTMLElement): Target {
  const fingerprint = fingerprintFor(element);
  const testId = element.getAttribute("data-testid");
  if (testId) return { testId, fingerprint };

  const ariaLabel = normalizeText(element.getAttribute("aria-label"));
  if (ariaLabel) {
    if (element instanceof HTMLSelectElement) return { role: "combobox", name: ariaLabel, fingerprint };
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      return { role: "textbox", name: ariaLabel, fingerprint };
    }
  }

  const labelText = labelTextFor(element);
  if (labelText) return { label: labelText, fingerprint };

  if (element.id) return { selector: `#${cssEscape(element.id)}`, fingerprint };

  if (element instanceof HTMLButtonElement) {
    return {
      role: "button",
      name: normalizeText(element.textContent) || element.getAttribute("aria-label") || "button",
      fingerprint,
    };
  }
  if (element instanceof HTMLAnchorElement) {
    return {
      role: "link",
      name: normalizeText(element.textContent) || element.getAttribute("aria-label") || "link",
      fingerprint,
    };
  }

  const explicitRole = normalizeText(element.getAttribute("role"));
  if (explicitRole) {
    return {
      role: explicitRole,
      name:
        normalizeText(element.textContent) ||
        ariaLabel ||
        normalizeText(element.getAttribute("title")) ||
        explicitRole,
      fingerprint,
    };
  }

  const text = normalizeText(element.textContent);
  if (text) return { text, fingerprint };
  return { selector: element.tagName.toLowerCase(), fingerprint };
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
  if (target.fingerprint) {
    lines.push("      fingerprint:");
    const fingerprint = target.fingerprint;
    for (const key of [
      "tag",
      "type",
      "role",
      "id",
      "name",
      "placeholder",
      "ariaLabel",
      "label",
      "text",
      "nearbyText",
      "path",
    ] as const) {
      const value = fingerprint[key];
      if (value) lines.push(`        ${key}: ${quote(value)}`);
    }
    if (fingerprint.classes?.length) {
      lines.push(`        classes: [${fingerprint.classes.map(quote).join(", ")}]`);
    }
  }
  if (step.action !== "click") lines.push(`    value: ${quote(step.value)}`);
  if (step.autoAdvance) lines.push("    autoAdvance: true");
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
  ];
  if (recording.feature) lines.push(`feature: ${quote(recording.feature)}`);
  if (recording.ticket) {
    lines.push("ticket:");
    for (const key of ["id", "url", "label", "system"] as const) {
      const value = recording.ticket[key];
      if (value) lines.push(`  ${key}: ${quote(value)}`);
    }
  }
  lines.push("", "start:", `  url: ${quote(recording.start.url)}`, "", "steps:");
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

function isFormControl(element: Element): element is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement {
  return (
    element instanceof HTMLInputElement ||
    element instanceof HTMLSelectElement ||
    element instanceof HTMLTextAreaElement
  );
}

function eventPath(event: Event): EventTarget[] {
  if (typeof event.composedPath === "function") {
    const path = event.composedPath();
    if (path.length > 0) return path;
  }
  return event.target ? [event.target] : [];
}

function findMatchingElement(path: EventTarget[], selector: string): Element | null {
  for (const node of path) {
    if (!(node instanceof Element)) continue;
    if (node.matches(selector)) return node;
    const ancestor = node.closest(selector);
    if (ancestor) return ancestor;
  }
  return null;
}

function resolveRecordedElement(event: Event): Element | null {
  const path = eventPath(event);
  if (path.length === 0) return null;

  // Prefer native controls and explicit ARIA interactive roles anywhere in the
  // composed path. This catches clicks on SVG icons/spans inside buttons,
  // Material controls, and custom role=button components.
  const interactiveSelector = [
    "button",
    "a",
    "input",
    "select",
    "textarea",
    "summary",
    "label",
    '[role="button"]',
    '[role="link"]',
    '[role="checkbox"]',
    '[role="radio"]',
    '[role="switch"]',
    '[role="tab"]',
    '[role="menuitem"]',
    '[role="option"]',
    '[contenteditable="true"]',
  ].join(",");
  const interactive = findMatchingElement(path, interactiveSelector);
  if (interactive) return interactive;

  const fallbackSelector = [
    "[data-testid]",
    "[tabindex]:not([tabindex='-1'])",
    "[onclick]",
    "tr",
    "li",
    "[class*='clickable']",
    "[class*='button']",
  ].join(",");
  const fallback = findMatchingElement(path, fallbackSelector);
  if (fallback) return fallback;

  // Last resort: capture the clicked element itself unless it is the page shell.
  for (const node of path) {
    if (!(node instanceof Element)) continue;
    const tag = node.tagName.toLowerCase();
    if (tag === "html" || tag === "body" || tag === "script" || tag === "style") continue;
    return node;
  }
  return null;
}

export function startRecording(options: RecorderOptions): RecordingHandle {
  const initial = options.initialRecording;
  const recording: Recording = initial
    ? (JSON.parse(JSON.stringify(initial)) as Recording)
    : {
        id: options.id,
        title: options.title,
        application: options.application,
        release: options.release,
        ...(options.feature ? { feature: options.feature } : {}),
        ...(options.ticket ? { ticket: options.ticket } : {}),
        start: { url: options.startUrl ?? `${window.location.origin}${window.location.pathname}` },
        steps: [],
      };
  const ignoreSelector = options.ignoreSelector ?? "[data-trail-recorder-ignore]";
  let stopped = false;
  let paused = options.startPaused === true;
  let stepNumber = recording.steps.reduce((max, step) => {
    const match = /^step-(\d+)$/.exec(step.id);
    return match ? Math.max(max, Number(match[1])) : max;
  }, recording.steps.length);
  const inputSteps = new WeakMap<Element, Extract<RecordedStep, { action: "input" | "select" }>>();

  const notify = (): void => {
    if (!options.onChange) return;
    try {
      options.onChange(JSON.parse(JSON.stringify(recording)) as Recording);
    } catch {
      options.onChange(recording);
    }
  };

  const record = (event: Event): void => {
    if (stopped || paused) return;
    const path = eventPath(event);
    if (path.length === 0) return;
    if (
      path.some(
        (node) => node instanceof Element && Boolean(node.closest(ignoreSelector)),
      )
    ) {
      return;
    }

    const element = resolveRecordedElement(event);
    if (!(element instanceof HTMLElement)) return;
    if (element instanceof HTMLInputElement && element.type === "password") return;
    if (event.type !== "click" && !isFormControl(element)) return;

    const resolvedTarget = targetFor(element);
    const name = targetName(resolvedTarget);
    const id = `step-${++stepNumber}`;

    if (event.type === "click") {
      // Form controls are captured via their change/input events instead of a
      // redundant click step (e.g. checkbox toggles).
      if (isFormControl(element)) return;
      recording.steps.push({
        id,
        action: "click",
        target: resolvedTarget,
        autoAdvance: true,
        instruction: `Click ${name}.`,
      });
      notify();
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
          autoAdvance: true,
          instruction: `Select ${element.value || name}.`,
        };
        inputSteps.set(element, step);
        recording.steps.push(step);
      }
      notify();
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
          autoAdvance: true,
          instruction: `Enter ${element.value || "the required value"} in ${name}.`,
        };
        inputSteps.set(element, step);
        recording.steps.push(step);
      }
      notify();
    }
  };

  window.addEventListener("click", record, true);
  window.addEventListener("change", record, true);
  window.addEventListener("input", record, true);

  const stop = (): Recording => {
    if (stopped) return recording;
    stopped = true;
    window.removeEventListener("click", record, true);
    window.removeEventListener("change", record, true);
    window.removeEventListener("input", record, true);
    return recording;
  };

  return {
    recording,
    stop,
    pause: () => {
      paused = true;
    },
    resume: () => {
      paused = false;
    },
    isPaused: () => paused,
    undoLastStep: () => {
      if (stopped || recording.steps.length === 0) return;
      recording.steps.pop();
      notify();
    },
    toYaml: () => recordingYaml(recording),
    toJson: () => JSON.stringify(recording, null, 2),
    download: (filename = `${recording.id}.yaml`) => downloadText(recordingYaml(recording), filename),
  };
}

export type { RecordedStep };
