import type { Target, TargetFingerprint } from "../../guide-schema/src/index.js";
import { TARGET_STRATEGY_ORDER } from "../../guide-schema/src/index.js";

export interface ResolveAttempt {
  strategy: string;
  detail: string;
  found: boolean;
}

export interface ResolveOptions {
  /** Allow fuzzy self-healing when no exact strategy matches. Defaults to true. */
  heal?: boolean;
  /** Step action used to bias healing toward the right kind of control. */
  action?: string;
}

export interface ResolveResult {
  element: HTMLElement | null;
  attempts: ResolveAttempt[];
  /** True when the element was found by fuzzy self-healing rather than an exact strategy. */
  healed: boolean;
  /** Confidence (0..1) of a healed match. */
  confidence?: number;
  /** A semantic target that can be saved and reused on the next run. */
  healedTarget?: Target;
}

/** Minimal implicit ARIA role mapping for the handful of controls guides commonly target. */
const IMPLICIT_ROLE_SELECTORS: Record<string, string> = {
  button: 'button, input[type="button"], input[type="submit"], input[type="reset"], [role="button"]',
  link: 'a[href], [role="link"]',
  textbox:
    'input:not([type]), input[type="text"], input[type="email"], input[type="search"], input[type="tel"], input[type="url"], input[type="password"], textarea, [role="textbox"]',
  checkbox: 'input[type="checkbox"], [role="checkbox"]',
  radio: 'input[type="radio"], [role="radio"]',
  combobox: 'select, [role="combobox"]',
  option: 'option, [role="option"]',
  heading: 'h1, h2, h3, h4, h5, h6, [role="heading"]',
  tab: '[role="tab"]',
};

const CANDIDATE_SELECTOR =
  'button, a[href], input, select, textarea, [role], [data-testid], h1, h2, h3, h4, h5, h6, p, span, div, li, td, label';

const HEAL_THRESHOLD = 0.48;
const MIN_PRIMARY_SIMILARITY = 0.6;

function normalize(text: string | null | undefined): string {
  return (text ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

function cleanText(text: string | null | undefined): string {
  return (text ?? "").trim().replace(/\s+/g, " ");
}

function isVisible(el: Element): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.hidden) return false;
  const style = window.getComputedStyle(el);
  return style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0";
}

function cssEscape(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") return CSS.escape(value);
  return value.replace(/([^\w-])/g, "\\$1");
}

/** A pragmatic subset of the accessible-name computation algorithm. */
function accessibleName(el: Element): string {
  const ariaLabel = el.getAttribute("aria-label");
  if (ariaLabel) return normalize(ariaLabel);

  const labelledBy = el.getAttribute("aria-labelledby");
  if (labelledBy) {
    const text = labelledBy
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" ");
    if (text.trim()) return normalize(text);
  }

  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    if (el.value) return normalize(el.value);
    if (el.placeholder) return normalize(el.placeholder);
  }

  return normalize(el.textContent);
}

function findByTestId(testId: string): ResolveAttempt & { element: HTMLElement | null } {
  const element = document.querySelector<HTMLElement>(
    `[data-testid="${cssEscape(testId)}"]`,
  );
  return { strategy: "testId", detail: `[data-testid="${testId}"]`, found: !!element, element };
}

function findByRole(role: string, name: string): ResolveAttempt & { element: HTMLElement | null } {
  const selector = IMPLICIT_ROLE_SELECTORS[role] ?? `[role="${role}"]`;
  const candidates = Array.from(document.querySelectorAll<HTMLElement>(selector)).filter(isVisible);
  const target = normalize(name);
  const element = candidates.find((el) => accessibleName(el) === target) ?? null;
  return { strategy: "role", detail: `role="${role}" name="${name}"`, found: !!element, element };
}

function findByLabel(label: string): ResolveAttempt & { element: HTMLElement | null } {
  const target = normalize(label);
  const labels = Array.from(document.querySelectorAll("label"));
  for (const labelEl of labels) {
    if (normalize(labelEl.textContent) !== target) continue;
    const forId = labelEl.getAttribute("for");
    if (forId) {
      const control = document.getElementById(forId);
      if (control instanceof HTMLElement && isVisible(control)) {
        return { strategy: "label", detail: `label="${label}"`, found: true, element: control };
      }
    }
    const nested = labelEl.querySelector<HTMLElement>("input, select, textarea");
    if (nested && isVisible(nested)) {
      return { strategy: "label", detail: `label="${label}"`, found: true, element: nested };
    }
  }
  return { strategy: "label", detail: `label="${label}"`, found: false, element: null };
}

const TEXT_CANDIDATE_SELECTOR =
  'button, a, [role="button"], [role="link"], input[type="submit"], input[type="button"], *';

function findByText(text: string): ResolveAttempt & { element: HTMLElement | null } {
  const target = normalize(text);
  let best: HTMLElement | null = null;
  let bestScore = Infinity;

  for (const el of document.querySelectorAll<HTMLElement>(TEXT_CANDIDATE_SELECTOR)) {
    if (!isVisible(el)) continue;
    const ownText = normalize(el.textContent);
    if (!ownText || !ownText.includes(target)) continue;
    // Prefer the smallest element that still contains the text (innermost match).
    const score = el.children.length + ownText.length;
    if (score < bestScore) {
      best = el;
      bestScore = score;
    }
  }

  return { strategy: "text", detail: `text="${text}"`, found: !!best, element: best };
}

function findBySelector(selector: string): ResolveAttempt & { element: HTMLElement | null } {
  let element: HTMLElement | null = null;
  try {
    element = document.querySelector<HTMLElement>(selector);
  } catch {
    // Invalid selector strings are surfaced as a failed attempt rather than throwing.
  }
  return { strategy: "selector", detail: selector, found: !!element, element };
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = previous[0]!;
    previous[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const saved = previous[j]!;
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      previous[j] = Math.min(previous[j]! + 1, previous[j - 1]! + 1, diagonal + cost);
      diagonal = saved;
    }
  }
  return previous[b.length]!;
}

function tokens(value: string): Set<string> {
  return new Set(
    value
      .split(/[^a-z0-9]+/i)
      .map((part) => part.toLowerCase())
      .filter(Boolean),
  );
}

/** Similarity between two labels, IDs, or short copy strings (0..1). */
export function textSimilarity(left: string | null | undefined, right: string | null | undefined): number {
  const a = normalize(left);
  const b = normalize(right);
  if (!a || !b) return 0;
  if (a === b) return 1;

  if (a.includes(b) || b.includes(a)) {
    return 0.65 + 0.3 * (Math.min(a.length, b.length) / Math.max(a.length, b.length));
  }

  const aTokens = tokens(a);
  const bTokens = tokens(b);
  let overlap = 0;
  for (const token of aTokens) if (bTokens.has(token)) overlap += 1;
  const tokenScore = overlap / Math.max(aTokens.size, bTokens.size, 1);
  const charScore = 1 - levenshtein(a, b) / Math.max(a.length, b.length);
  return Math.max(0.25 * tokenScore + 0.75 * charScore, 0.8 * tokenScore);
}

function implicitRole(el: HTMLElement): string | undefined {
  const explicit = el.getAttribute("role");
  if (explicit) return explicit.split(/\s+/)[0];
  const tag = el.tagName.toLowerCase();
  if (tag === "button") return "button";
  if (tag === "a" && el.hasAttribute("href")) return "link";
  if (tag === "select") return "combobox";
  if (tag === "textarea") return "textbox";
  if (tag === "input") {
    const type = (el as HTMLInputElement).type;
    if (type === "submit" || type === "button" || type === "reset") return "button";
    if (type === "checkbox") return "checkbox";
    if (type === "radio") return "radio";
    return "textbox";
  }
  if (/^h[1-6]$/.test(tag)) return "heading";
  return undefined;
}

function labelTextFor(el: HTMLElement): string {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)) {
    return "";
  }
  if (el.id) {
    const label = document.querySelector<HTMLLabelElement>(`label[for="${cssEscape(el.id)}"]`);
    if (label) return cleanText(label.textContent);
  }
  const parentLabel = el.closest("label");
  if (parentLabel) {
    const clone = parentLabel.cloneNode(true) as HTMLElement;
    clone.querySelectorAll("input, select, textarea").forEach((node) => node.remove());
    return cleanText(clone.textContent);
  }
  return "";
}

function elementPath(el: HTMLElement): string {
  const parts: string[] = [];
  let current: HTMLElement | null = el;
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

interface Candidate {
  el: HTMLElement;
  tag: string;
  type: string;
  role?: string;
  testId: string;
  id: string;
  nameAttr: string;
  placeholder: string;
  ariaLabel: string;
  labelText: string;
  text: string;
  nearbyText: string;
  classes: string[];
  path: string;
}

function describeCandidate(el: HTMLElement): Candidate {
  const tag = el.tagName.toLowerCase();
  const ariaLabel = cleanText(el.getAttribute("aria-label"));
  const labelText = labelTextFor(el);
  const ownText = cleanText(el.textContent);
  const parentText = cleanText(el.parentElement?.textContent);
  const nearbyText = parentText && parentText !== ownText ? parentText.slice(0, 160) : "";
  return {
    el,
    tag,
    type: el.getAttribute("type") ?? "",
    role: implicitRole(el),
    testId: el.getAttribute("data-testid") ?? "",
    id: el.id,
    nameAttr: el.getAttribute("name") ?? "",
    placeholder: el.getAttribute("placeholder") ?? "",
    ariaLabel,
    labelText,
    text: ownText.slice(0, 200),
    nearbyText,
    classes: Array.from(el.classList).slice(0, 12),
    path: elementPath(el),
  };
}

function fingerprintScore(fingerprint: TargetFingerprint | undefined, candidate: Candidate): number {
  if (!fingerprint) return 0;
  const scores: number[] = [];
  const add = (weight: number, value: number) => scores.push(value, weight);

  if (fingerprint.tag) add(0.5, normalize(fingerprint.tag) === candidate.tag ? 1 : 0);
  if (fingerprint.type) add(0.5, normalize(fingerprint.type) === normalize(candidate.type) ? 1 : 0);
  if (fingerprint.role) add(0.75, textSimilarity(fingerprint.role, candidate.role));
  if (fingerprint.id) add(1, textSimilarity(fingerprint.id, candidate.id));
  if (fingerprint.name) add(1, textSimilarity(fingerprint.name, candidate.nameAttr || candidate.testId));
  if (fingerprint.placeholder) add(0.9, textSimilarity(fingerprint.placeholder, candidate.placeholder));
  if (fingerprint.ariaLabel) add(0.9, textSimilarity(fingerprint.ariaLabel, candidate.ariaLabel));
  if (fingerprint.label) add(0.9, textSimilarity(fingerprint.label, candidate.labelText));
  if (fingerprint.text) {
    add(0.9, Math.max(textSimilarity(fingerprint.text, candidate.ariaLabel), textSimilarity(fingerprint.text, candidate.text)));
  }
  if (fingerprint.nearbyText) add(0.35, textSimilarity(fingerprint.nearbyText, candidate.nearbyText));
  if (fingerprint.path) add(0.75, textSimilarity(fingerprint.path, candidate.path));
  if (fingerprint.classes?.length) {
    const expected = new Set(fingerprint.classes.map(normalize));
    const actual = new Set(candidate.classes.map(normalize));
    let shared = 0;
    for (const item of expected) if (actual.has(item)) shared += 1;
    add(0.4, shared / Math.max(expected.size, actual.size, 1));
  }

  if (scores.length === 0) return 0;
  let weighted = 0;
  let total = 0;
  for (let index = 0; index < scores.length; index += 2) {
    weighted += scores[index]! * scores[index + 1]!;
    total += scores[index + 1]!;
  }
  return total > 0 ? weighted / total : 0;
}

function actionCompatible(action: string | undefined, candidate: Candidate): boolean {
  if (!action) return true;
  if (action === "input") return candidate.tag === "input" || candidate.tag === "textarea" || candidate.role === "textbox";
  if (action === "select") return candidate.tag === "select" || candidate.role === "combobox";
  if (action === "click") {
    return candidate.tag === "button" || candidate.tag === "a" || candidate.role === "button" || candidate.role === "link";
  }
  return true;
}

function scoreCandidate(target: Target, candidate: Candidate, action?: string): number {
  const hints: number[] = [];
  if (target.testId) {
    hints.push(textSimilarity(target.testId, candidate.testId || candidate.id || candidate.nameAttr));
  }
  if (target.role && target.name) {
    const roleMatch = textSimilarity(target.role, candidate.role);
    const nameMatch = textSimilarity(target.name, candidateAccessibleName(candidate));
    hints.push(0.25 * roleMatch + 0.75 * nameMatch);
  }
  if (target.label) {
    hints.push(
      Math.max(
        textSimilarity(target.label, candidate.labelText),
        textSimilarity(target.label, candidate.ariaLabel),
        textSimilarity(target.label, candidate.placeholder),
      ),
    );
  }
  if (target.text) {
    hints.push(
      Math.max(
        textSimilarity(target.text, candidate.text),
        textSimilarity(target.text, candidate.ariaLabel),
        textSimilarity(target.text, candidate.labelText),
        textSimilarity(target.text, candidate.placeholder),
      ),
    );
  }
  if (target.selector) {
    const idSelector = target.selector.startsWith("#") ? target.selector.slice(1) : target.selector;
    hints.push(textSimilarity(idSelector, candidate.id || candidate.path));
  }

  const primary = hints.length > 0 ? hints.reduce((sum, value) => sum + value, 0) / hints.length : 0;
  const fp = fingerprintScore(target.fingerprint, candidate);
  let score = fp > 0 ? primary * 0.7 + fp * 0.3 : primary;

  if (!actionCompatible(action, candidate)) score *= action === "verify" ? 0.9 : 0.35;
  // Penalize huge container elements that merely contain matching text.
  if (candidate.tag === "div" || candidate.tag === "span") {
    if (candidate.text.length > 160) score *= 0.6;
  }
  return score;
}

function targetForElement(el: HTMLElement): Target {
  const candidate = describeCandidate(el);
  const fingerprint: TargetFingerprint = {
    ...(candidate.tag ? { tag: candidate.tag } : {}),
    ...(candidate.type ? { type: candidate.type } : {}),
    ...(candidate.role ? { role: candidate.role } : {}),
    ...(candidate.id ? { id: candidate.id } : {}),
    ...(candidate.nameAttr ? { name: candidate.nameAttr } : {}),
    ...(candidate.placeholder ? { placeholder: candidate.placeholder } : {}),
    ...(candidate.ariaLabel ? { ariaLabel: candidate.ariaLabel } : {}),
    ...(candidate.labelText ? { label: candidate.labelText } : {}),
    ...(candidate.text ? { text: candidate.text.slice(0, 120) } : {}),
    ...(candidate.path ? { path: candidate.path } : {}),
    ...(candidate.classes.length > 0 ? { classes: candidate.classes } : {}),
  };

  if (candidate.testId) return { testId: candidate.testId, fingerprint };
  if (candidate.labelText) return { label: candidate.labelText, fingerprint };
  if (candidate.ariaLabel && candidate.role) {
    return { role: candidate.role, name: candidate.ariaLabel, fingerprint };
  }
  if (candidate.id) return { selector: `#${cssEscape(candidate.id)}`, fingerprint };
  if (candidate.role && (candidate.text || candidate.nameAttr)) {
    const name = candidate.ariaLabel || candidate.text || candidate.nameAttr;
    return { role: candidate.role, name, fingerprint };
  }
  if (candidate.text) return { text: candidate.text.slice(0, 120), fingerprint };
  return { selector: candidate.tag, fingerprint };
}

/**
 * Mirrors the accessible-name preference order used by exact role matching:
 * `aria-label` wins over visible text, so a profile button with an aria-label
 * cannot score as its username just because the username happens to resemble
 * the guide target (for example a profile named "Farm").
 */
function candidateAccessibleName(candidate: Candidate): string {
  return (
    candidate.ariaLabel ||
    candidate.labelText ||
    candidate.placeholder ||
    candidate.nameAttr ||
    candidate.text
  );
}

function primarySimilarity(target: Target, candidate: Candidate): number | null {
  if (target.testId) {
    return textSimilarity(target.testId, candidate.testId || candidate.id || candidate.nameAttr);
  }
  if (target.label) {
    return Math.max(
      textSimilarity(target.label, candidate.labelText),
      textSimilarity(target.label, candidate.ariaLabel),
      textSimilarity(target.label, candidate.placeholder),
    );
  }
  if (target.role && target.name) {
    return textSimilarity(target.name, candidateAccessibleName(candidate));
  }
  if (target.text) {
    return Math.max(
      textSimilarity(target.text, candidate.text),
      textSimilarity(target.text, candidate.ariaLabel),
      textSimilarity(target.text, candidate.labelText),
      textSimilarity(target.text, candidate.placeholder),
    );
  }
  return null;
}

/**
 * Guards the fuzzy self-healing pass against unrelated controls that merely
 * share generic markup (for example another `<button>` in the page header).
 * Generic tag/role/path overlap alone must not be enough to hijack a step
 * while the real target is still loading.
 */
function passesPrimaryMatchGate(target: Target, candidate: Candidate): boolean {
  const similarity = primarySimilarity(target, candidate);
  return similarity === null || similarity >= MIN_PRIMARY_SIMILARITY;
}

function primaryIdentity(target: Target): string | null {
  if (target.testId) return target.testId;
  if (target.label) return target.label;
  if (target.role && target.name) return target.name;
  if (target.text) return target.text;
  return null;
}

function learnedIdentity(learned: Target): string | null {
  return learned.name ?? learned.text ?? learned.label ?? learned.testId ?? null;
}

/**
 * Returns false when a previously learned/healed target no longer resembles
 * the guide's declared target (for example, a stale self-heal that was saved
 * against an unrelated header button during a slow page load).
 */
export function isPlausibleHealedTarget(original: Target, learned: Target): boolean {
  const expected = primaryIdentity(original);
  if (!expected) return true;
  const actual = learnedIdentity(learned);
  if (!actual) return false;
  return textSimilarity(expected, actual) >= MIN_PRIMARY_SIMILARITY;
}

function healTarget(
  target: Target,
  options: ResolveOptions,
): { element: HTMLElement; confidence: number; healedTarget: Target } | null {
  const seen = new Set<HTMLElement>();
  const candidates: Candidate[] = [];

  for (const el of document.querySelectorAll<HTMLElement>(CANDIDATE_SELECTOR)) {
    if (seen.has(el)) continue;
    seen.add(el);
    if (!isVisible(el)) continue;
    if (el.closest(".tg-root, [data-trail-recorder-ignore]")) continue;
    candidates.push(describeCandidate(el));
  }

  let best: { candidate: Candidate; score: number } | null = null;
  let secondScore = 0;

  for (const candidate of candidates) {
    if (!passesPrimaryMatchGate(target, candidate)) continue;
    const score = scoreCandidate(target, candidate, options.action);
    if (!best || score > best.score) {
      if (best) secondScore = best.score;
      best = { candidate, score };
    } else if (score > secondScore) {
      secondScore = score;
    }
  }

  if (!best || best.score < HEAL_THRESHOLD) return null;
  // Prefer leaving the step unresolved when two unrelated elements tie closely.
  if (secondScore >= best.score - 0.01 && best.score < 0.7) return null;

  return {
    element: best.candidate.el,
    confidence: Math.min(1, best.score),
    healedTarget: targetForElement(best.candidate.el),
  };
}

/**
 * Resolves a guide {@link Target} to a DOM element, trying each strategy present on
 * the target in priority order: testId -> role/name -> label -> text -> selector.
 * If none match, a fuzzy self-healing pass adapts the target to changed labels,
 * copy, IDs, or markup.
 */
export function resolveTarget(target: Target, options: ResolveOptions = {}): ResolveResult {
  const attempts: ResolveAttempt[] = [];

  for (const strategy of TARGET_STRATEGY_ORDER) {
    let result: ResolveAttempt & { element: HTMLElement | null };

    if (strategy === "testId" && target.testId) {
      result = findByTestId(target.testId);
    } else if (strategy === "role" && target.role && target.name) {
      result = findByRole(target.role, target.name);
    } else if (strategy === "label" && target.label) {
      result = findByLabel(target.label);
    } else if (strategy === "text" && target.text) {
      result = findByText(target.text);
    } else if (strategy === "selector" && target.selector) {
      result = findBySelector(target.selector);
    } else {
      continue;
    }

    attempts.push({ strategy: result.strategy, detail: result.detail, found: result.found });
    if (result.element) {
      return { element: result.element, attempts, healed: false };
    }
  }

  if (options.heal !== false) {
    const healed = healTarget(target, options);
    if (healed) {
      const detail = `${describeCandidate(healed.element).tag} (confidence ${healed.confidence.toFixed(2)})`;
      attempts.push({ strategy: "healed", detail, found: true });
      return {
        element: healed.element,
        attempts,
        healed: true,
        confidence: healed.confidence,
        healedTarget: healed.healedTarget,
      };
    }
  }

  return { element: null, attempts, healed: false };
}
