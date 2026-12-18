import type { Guide, GuideStep } from "../../guide-schema/src/index.js";
import type { GuideCheckpoint } from "./session-storage.js";
import { resolveTarget } from "./target-resolver.js";

export function resolveCheckpointIndex(guide: Guide, checkpoint: GuideCheckpoint | null): number | null {
  if (!checkpoint) return 0;
  const index = guide.steps.findIndex((step) => step.id === checkpoint.stepId);
  return index >= 0 ? index : null;
}

const INTERACTION_ACTIONS = new Set<GuideStep["action"]>(["click", "input", "select"]);

function stepTargetIsPresent(step: GuideStep): boolean {
  if (!("target" in step) || !step.target) return false;
  return resolveTarget(step.target).element !== null;
}

/**
 * A checkpoint can outlive the DOM state it was created in — a manual refresh
 * closes the form or modal that the saved step expects. For interaction steps,
 * walk back to the nearest earlier step whose target still exists so the tester
 * can rebuild that state instead of hitting "Target Not Found". Non-interaction
 * steps (verify/wait/navigate) are left alone because their target may appear
 * asynchronously.
 */
export function resolveResumeIndex(guide: Guide, requestedIndex: number): number {
  const current = guide.steps[requestedIndex];
  if (!current || requestedIndex <= 0) return 0;
  if (!INTERACTION_ACTIONS.has(current.action) || stepTargetIsPresent(current)) return requestedIndex;

  for (let index = requestedIndex - 1; index >= 0; index--) {
    if (stepTargetIsPresent(guide.steps[index]!)) return index;
  }
  return requestedIndex;
}

export class GuideState {
  readonly guide: Guide;
  private index: number;

  constructor(guide: Guide, startIndex = 0) {
    this.guide = guide;
    this.index = Math.min(Math.max(startIndex, 0), guide.steps.length - 1);
  }

  get currentIndex(): number {
    return this.index;
  }

  get currentStep() {
    return this.guide.steps[this.index]!;
  }

  get total(): number {
    return this.guide.steps.length;
  }

  get isFirst(): boolean {
    return this.index === 0;
  }

  get isLast(): boolean {
    return this.index === this.guide.steps.length - 1;
  }

  next(): boolean {
    if (this.isLast) return false;
    this.index += 1;
    return true;
  }

  back(): boolean {
    if (this.isFirst) return false;
    this.index -= 1;
    return true;
  }

  reset(): void {
    this.index = 0;
  }
}
