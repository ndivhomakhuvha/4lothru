import type { Target } from "../../guide-schema/src/index.js";

export interface HealedTargetRecord {
  release: string;
  guideId: string;
  stepId: string;
  target: Target;
  learnedAt: string;
}

export interface GuideCheckpoint {
  release: string;
  guideId: string;
  stepIndex: number;
  stepId: string;
}

/**
 * The guide the tester is currently working through. Kept separately from the
 * step checkpoint so the guide can be resumed even when the current URL no
 * longer carries `?trail=&release=` (for example after an OAuth/SSO login
 * redirect strips the query string).
 */
export interface ActiveGuide {
  release: string;
  guideId: string;
  url: string;
}

const STORAGE_KEY = "trail:checkpoint";
const ACTIVE_GUIDE_KEY = "trail:active-guide";
// Versioned key: legacy learned targets from earlier self-heal heuristics are ignored.
const HEALED_TARGETS_KEY = "trail:healed-targets:v2";

function safeLocalStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function healedKey(release: string, guideId: string, stepId: string): string {
  return `${release}::${guideId}::${stepId}`;
}

function readHealedRecords(): Record<string, HealedTargetRecord> {
  const storage = safeLocalStorage();
  if (!storage) return {};
  try {
    const raw = storage.getItem(HEALED_TARGETS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, HealedTargetRecord>) : {};
  } catch {
    return {};
  }
}

export function saveHealedTarget(input: Omit<HealedTargetRecord, "learnedAt">): void {
  const storage = safeLocalStorage();
  if (!storage) return;
  try {
    const records = readHealedRecords();
    records[healedKey(input.release, input.guideId, input.stepId)] = {
      ...input,
      learnedAt: new Date().toISOString(),
    };
    storage.setItem(HEALED_TARGETS_KEY, JSON.stringify(records));
  } catch {
    // Storage can be full/disabled; self-healing still works for this run.
  }
}

export function loadHealedTarget(release: string, guideId: string, stepId: string): Target | null {
  const records = readHealedRecords();
  const record = records[healedKey(release, guideId, stepId)];
  return record?.target ?? null;
}

export function clearHealedTargets(): void {
  const storage = safeLocalStorage();
  if (!storage) return;
  try {
    storage.removeItem(HEALED_TARGETS_KEY);
  } catch {
    // Ignore.
  }
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function safeSessionStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function saveCheckpoint(checkpoint: GuideCheckpoint): void {
  const storage = safeSessionStorage();
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(checkpoint));
  } catch {
    // Storage can throw when full/disabled; progress simply won't survive a reload.
  }
}

export function loadCheckpoint(release: string, guideId: string): GuideCheckpoint | null {
  const storage = safeSessionStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GuideCheckpoint>;
    if (
      parsed.release === release &&
      parsed.guideId === guideId &&
      typeof parsed.stepIndex === "number" &&
      Number.isInteger(parsed.stepIndex) &&
      typeof parsed.stepId === "string"
    ) {
      return { release, guideId, stepIndex: parsed.stepIndex, stepId: parsed.stepId };
    }
    storage.removeItem(STORAGE_KEY);
    return null;
  } catch {
    clearCheckpoint();
    return null;
  }
}

export function clearCheckpoint(): void {
  const storage = safeSessionStorage();
  if (!storage) return;
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore.
  }
}

export function saveActiveGuide(guide: ActiveGuide): void {
  const storage = safeSessionStorage();
  if (!storage) return;
  try {
    storage.setItem(ACTIVE_GUIDE_KEY, JSON.stringify(guide));
  } catch {
    // Storage can throw when full/disabled; the guide just won't survive a reload.
  }
}

export function loadActiveGuide(): ActiveGuide | null {
  const storage = safeSessionStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(ACTIVE_GUIDE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveGuide>;
    if (isNonEmptyString(parsed.release) && isNonEmptyString(parsed.guideId) && isNonEmptyString(parsed.url)) {
      return { release: parsed.release, guideId: parsed.guideId, url: parsed.url };
    }
    storage.removeItem(ACTIVE_GUIDE_KEY);
    return null;
  } catch {
    clearActiveGuide();
    return null;
  }
}

export function clearActiveGuide(): void {
  const storage = safeSessionStorage();
  if (!storage) return;
  try {
    storage.removeItem(ACTIVE_GUIDE_KEY);
  } catch {
    // Ignore.
  }
}
