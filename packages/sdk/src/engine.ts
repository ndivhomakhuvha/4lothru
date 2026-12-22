import type { Guide, GuideStep, StepCondition, Target } from "../../guide-schema/src/index.js";
import { GuideState } from "./state.js";
import { Overlay } from "./overlay.js";
import { isPlausibleHealedTarget, resolveTarget, type ResolveResult } from "./target-resolver.js";
import { waitForElement } from "./dom-watcher.js";
import { hasAcceptableValue, hasExactValue } from "./step-value.js";
import { onLocationChange } from "./spa-router.js";
import {
  saveCheckpoint,
  clearCheckpoint,
  clearActiveGuide,
  loadHealedTarget,
  saveHealedTarget,
} from "./session-storage.js";
import { RunReporter } from "./run-reporter.js";

const DEFAULT_TARGET_TIMEOUT_MS = 10_000;

export interface EngineOptions {
  guide: Guide;
  release: string;
  startIndex: number;
  reporter?: RunReporter;
  recordingEnabled?: boolean;
  runViewerUrl?: string;
  onExit?: () => void;
}

export interface TrailHandle {
  next: () => void;
  back: () => void;
  exit: () => void;
}

/** Orchestrates step state, target resolution, the overlay, and SPA route changes. */
export class TrailEngine implements TrailHandle {
  private readonly guide: Guide;
  private readonly release: string;
  private readonly state: GuideState;
  private readonly overlay: Overlay;
  private readonly unsubscribeLocation: () => void;
  private readonly onExitCallback?: () => void;
  private readonly reporter?: RunReporter;
  private readonly runViewerUrl?: string;
  private completedRun = false;
  private cancelWait: (() => void) | null = null;
  private cancelStepCompletion: (() => void) | null = null;
  private currentStepComplete = false;
  private currentStepReported = false;
  private advancing = false;
  private currentTarget: HTMLElement | null = null;
  private currentStepHealed: { healed?: boolean; healedTarget?: Record<string, unknown> } = {};
  private lastResolution: ResolveResult | null = null;
  private destroyed = false;
  private tearingDown = false;

  constructor(options: EngineOptions) {
    this.guide = options.guide;
    this.release = options.release;
    this.state = new GuideState(options.guide, options.startIndex);
    this.onExitCallback = options.onExit;
    this.reporter = options.reporter;
    this.runViewerUrl = options.runViewerUrl;

    this.overlay = new Overlay({
      onNext: () => this.next(),
      onBack: () => this.back(),
      onExit: () => this.exit(),
      onEscape: () => this.dismiss(),
      onRetry: () => this.activateCurrentStep(),
      onRestart: () => this.startOver(),
      recordingEnabled: options.recordingEnabled,
    });

    // A completed action may trigger navigation before the tester presses Next.
    this.unsubscribeLocation = onLocationChange(() => {
      if (!this.currentStepComplete) this.activateCurrentStep();
    });

    this.activateCurrentStep();
  }

  next(): void {
    if (this.destroyed || this.tearingDown || !this.currentStepComplete || this.advancing) return;
    this.cancelWait?.();
    this.currentStepReported = true;
    const fromIndex = this.state.currentIndex;
    const reporting = this.reporter?.stepPassed(this.state.currentStep, fromIndex, {
      ...this.currentStepHealed,
      screenshotTarget: this.currentTarget,
    });
    if (this.state.isLast) {
      this.complete();
      return;
    }
    this.advancing = true;
    const advance = (): void => {
      if (
        this.destroyed ||
        !this.advancing ||
        this.state.currentIndex !== fromIndex ||
        this.state.currentIndex >= this.state.total - 1
      ) {
        return;
      }
      this.advancing = false;
      this.state.next();
      this.activateCurrentStep();
    };
    // Wait for the screenshot before advancing so later steps/app state cannot
    // overwrite the evidence captured for this step.
    if (reporting) void reporting.then(advance);
    else advance();
  }

  back(): void {
    if (this.destroyed || this.tearingDown) return;
    this.cancelWait?.();
    this.state.back();
    this.activateCurrentStep();
  }

  /** Restart the guide from step 1, e.g. after a refresh lost the page state. */
  startOver(): void {
    if (this.destroyed || this.tearingDown) return;
    this.cancelWait?.();
    this.state.reset();
    this.activateCurrentStep();
  }

  exit(): void {
    this.teardown(true);
  }

  /**
   * Closes the guide in place, keeping the tester on the application page.
   * Escape uses this so dismissing the overlay does not navigate away.
   */
  private dismiss(): void {
    this.teardown(false);
  }

  private teardown(returnToViewer: boolean): void {
    if (this.destroyed || this.tearingDown) return;
    this.tearingDown = true;
    if (this.currentStepComplete && !this.currentStepReported) {
      this.currentStepReported = true;
      void this.reporter?.stepPassed(this.state.currentStep, this.state.currentIndex, {
        ...this.currentStepHealed,
        screenshotTarget: this.currentTarget,
      });
    }
    clearCheckpoint();
    clearActiveGuide();
    const result = this.completedRun ? this.reporter?.flush() : this.reporter?.exited();
    void Promise.resolve(result).then((runId) => {
      // Keep the overlay mounted until the final/exit screenshot has been taken.
      this.destroy();
      if (returnToViewer && this.runViewerUrl) {
        const viewer = this.runViewerUrl.replace(/\/$/, "");
        // Always return the tester to the viewer's evidence page for this guide.
        const destination = runId
          ? `${viewer}/g/${encodeURIComponent(this.release)}/${encodeURIComponent(this.guide.id)}/evidence?run=${encodeURIComponent(runId)}`
          : `${viewer}/g/${encodeURIComponent(this.release)}/${encodeURIComponent(this.guide.id)}/evidence`;
        window.location.assign(destination);
        return;
      }
      this.onExitCallback?.();
    });
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.cancelWait?.();
    this.cancelStepCompletion?.();
    this.unsubscribeLocation();
    this.overlay.destroy();
  }

  private persist(): void {
    saveCheckpoint({
      release: this.release,
      guideId: this.guide.id,
      stepIndex: this.state.currentIndex,
      stepId: this.state.currentStep.id,
    });
  }

  private resolveStepTarget(target: Target, step: GuideStep): ResolveResult {
    // 1. Exact strategies always win so an up-to-date guide uses its declared target.
    const exact = resolveTarget(target, { action: step.action, heal: false });
    if (exact.element) return exact;

    // 2. A previously healed locator is tried before fuzzy matching again.
    const learned = loadHealedTarget(this.release, this.guide.id, step.id);
    if (learned && isPlausibleHealedTarget(target, learned)) {
      const learnedResult = resolveTarget(learned, { action: step.action, heal: false });
      if (learnedResult.element) {
        return {
          ...learnedResult,
          healed: true,
          healedTarget: learned,
          attempts: [...exact.attempts, ...learnedResult.attempts],
        };
      }
    }

    // 3. Self-heal against changed copy/IDs/markup and remember the new target.
    const healed = resolveTarget(target, { action: step.action, heal: true });
    if (healed.element && healed.healed && healed.healedTarget) {
      saveHealedTarget({
        release: this.release,
        guideId: this.guide.id,
        stepId: step.id,
        target: healed.healedTarget,
      });
    }
    return healed;
  }

  private activateCurrentStep(): void {
    if (this.destroyed) return;
    this.cancelWait?.();
    this.cancelStepCompletion?.();
    this.cancelStepCompletion = null;
    this.currentStepComplete = false;
    this.currentStepReported = false;
    this.advancing = false;
    this.currentTarget = null;
    this.currentStepHealed = {};
    this.lastResolution = null;
    this.overlay.setFocusTarget(null);
    this.persist();

    const step = this.state.currentStep;
    this.reporter?.stepStarted(step, this.state.currentIndex);

    if (step.when) {
      this.overlay.renderLocating({
        stepNumber: this.state.currentIndex + 1,
        totalSteps: this.state.total,
        title: this.guide.title,
        instruction: step.instruction,
      });
      const { promise, cancel } = this.waitForCondition(step.when, step);
      this.cancelWait = cancel;
      promise.then((met) => {
        if (this.destroyed) return;
        if (!met) {
          this.reporter?.stepSkipped(step, this.state.currentIndex, "Condition not met.");
          this.advanceAfterSkip();
          return;
        }
        this.activateStepBody(step);
      });
      return;
    }

    this.activateStepBody(step);
  }

  private advanceAfterSkip(): void {
    if (this.state.isLast) {
      this.complete();
      return;
    }
    this.state.next();
    this.activateCurrentStep();
  }

  private waitForCondition(
    condition: StepCondition,
    step: GuideStep,
  ): { promise: Promise<boolean>; cancel: () => void } {
    const stepTimeout = "timeoutMs" in step ? step.timeoutMs : undefined;
    const timeoutMs = condition.timeoutMs ?? stepTimeout ?? 1500;
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let interval: ReturnType<typeof setInterval> | null = null;
    let resolvePromise!: (value: boolean) => void;
    const promise = new Promise<boolean>((resolve) => {
      resolvePromise = resolve;
    });

    const cleanup = (): void => {
      if (timer !== null) clearTimeout(timer);
      if (interval !== null) clearInterval(interval);
      timer = null;
      interval = null;
    };

    const settle = (value: boolean): void => {
      if (settled) return;
      settled = true;
      cleanup();
      resolvePromise(value);
    };

    const isMet = (): boolean => {
      const presentOk = !condition.present || Boolean(resolveTarget(condition.present, { heal: false }).element);
      if (!presentOk) return false;
      const absentOk = !condition.absent || !resolveTarget(condition.absent, { heal: false }).element;
      return absentOk;
    };

    if (isMet()) settle(true);
    else {
      interval = setInterval(() => {
        if (isMet()) settle(true);
      }, 100);
      timer = setTimeout(() => settle(false), timeoutMs);
    }

    return { promise, cancel: () => settle(false) };
  }

  private activateStepBody(step: GuideStep): void {
    if (step.action === "navigate") {
      this.handleNavigateStep(step);
      return;
    }

    const target: Target | undefined = "target" in step ? step.target : undefined;

    if (!target) {
      this.renderReady(null, step);
      return;
    }

    this.overlay.renderLocating({
      stepNumber: this.state.currentIndex + 1,
      totalSteps: this.state.total,
      title: this.guide.title,
      instruction: step.instruction,
    });

    const timeoutMs =
      ("timeoutMs" in step ? step.timeoutMs : undefined) ?? DEFAULT_TARGET_TIMEOUT_MS;
    const { promise, cancel } = waitForElement(
      () => {
        const resolution = this.resolveStepTarget(target, step);
        this.lastResolution = resolution;
        return resolution.element;
      },
      { timeoutMs },
    );
    this.cancelWait = cancel;

    promise.then((result) => {
      if (this.destroyed) return;
      if (result.timedOut || !result.element) {
        this.reporter?.stepFailed(step, this.state.currentIndex, "Target not found.");
        this.renderMissingTarget(step, target);
        return;
      }
      const resolution = this.lastResolution;
      const healed = Boolean(resolution?.healed);
      if (healed) {
        this.currentStepHealed = {
          healed: true,
          healedTarget: resolution?.healedTarget as Record<string, unknown> | undefined,
        };
      }
      this.overlay.scrollToTarget(result.element);
      this.renderReady(result.element, step, healed);
    });
  }

  private handleNavigateStep(step: Extract<GuideStep, { action: "navigate" }>): void {
    const destination = new URL(step.url, window.location.origin);
    if (window.location.pathname === destination.pathname) {
      this.renderReady(null, step);
      return;
    }

    // Persist the *next* step so a full page navigation resumes past this one.
    saveCheckpoint({
      release: this.release,
      guideId: this.guide.id,
      stepIndex: Math.min(this.state.currentIndex + 1, this.state.total - 1),
      stepId: this.guide.steps[Math.min(this.state.currentIndex + 1, this.state.total - 1)]!.id,
    });
    destination.searchParams.set("trail", this.guide.id);
    destination.searchParams.set("release", this.release);
    window.location.assign(destination.toString());
  }

  private renderReady(element: HTMLElement | null, step: GuideStep, healed = false): void {
    this.currentTarget = element;
    this.overlay.setFocusTarget(element);
    if (element) {
      this.overlay.spotlight.attachTo(element);
    } else {
      this.overlay.spotlight.hide();
    }
    this.overlay.renderStep({
      stepNumber: this.state.currentIndex + 1,
      totalSteps: this.state.total,
      title: this.guide.title,
      instruction: step.instruction,
      canGoBack: !this.state.isFirst,
      canGoNext: this.watchStepCompletion(element, step),
      nextLabel: this.state.isLast ? "Finish" : "Next",
      healingNotice: healed ? "Adapted to a recent UI change in this application." : undefined,
    });
  }

  private watchStepCompletion(element: HTMLElement | null, step: GuideStep): boolean {
    if (!element || step.action === "verify" || step.action === "wait" || step.action === "navigate") {
      this.currentStepComplete = true;
      return true;
    }

    const controller = new AbortController();
    this.cancelStepCompletion = () => controller.abort();

    if (step.action === "input" || step.action === "select") {
      // By default any value the field accepts is enough; `exactValue` opts
      // into matching the guide's sample for tests that need a fixed entry.
      const isSatisfied = () =>
        step.exactValue ? hasExactValue(element, step.value) : hasAcceptableValue(element);
      const markComplete = () => {
        this.currentStepComplete = true;
        this.overlay.setNextEnabled(true);
      };
      const updateCompletion = () => {
        if (!isSatisfied()) {
          this.currentStepComplete = false;
          this.overlay.setNextEnabled(false);
          return false;
        }
        markComplete();
        return true;
      };

      element.addEventListener("input", updateCompletion, { signal: controller.signal });
      // Auto-advance on `change` rather than `input`: with flexible validation
      // the first keystroke can already be valid, which would skip the rest of
      // the value the tester is still typing.
      element.addEventListener(
        "change",
        () => {
          if (updateCompletion() && step.autoAdvance) this.next();
        },
        { signal: controller.signal },
      );

      const initiallyComplete = updateCompletion();
      if (initiallyComplete && step.autoAdvance) {
        queueMicrotask(() => {
          if (!controller.signal.aborted && !this.destroyed) this.next();
        });
      }
      return initiallyComplete;
    }

    element.addEventListener(
      "click",
      () => {
        this.currentStepComplete = true;
        this.overlay.setNextEnabled(true);
        if (step.autoAdvance) this.next();
      },
      { once: true, signal: controller.signal },
    );
    return false;
  }

  private renderMissingTarget(step: GuideStep, target: Target): void {
    const { attempts } = resolveTarget(target);
    const detail = attempts
      .map((attempt) => `${attempt.strategy}: ${attempt.detail} — ${attempt.found ? "found" : "not found"}`)
      .join(" | ");
    this.overlay.renderError({
      title: "Target Not Found",
      message:
        `${step.instruction}\n\nThe application element could not be located. Possible causes: ` +
        "wrong page, application still loading, UI changed, or the guide is outdated.",
      detail,
      showRetry: true,
      showRestart: !this.state.isFirst,
    });
  }

  private complete(): void {
    this.cancelWait?.();
    this.overlay.setFocusTarget(null);
    clearCheckpoint();
    clearActiveGuide();
    this.completedRun = true;
    this.overlay.renderComplete(this.guide.title, this.state.total, () => this.restart());
    void this.reporter?.completed();
  }

  private restart(): void {
    const destination = new URL(this.guide.start.url, window.location.origin);
    const current = window.location;
    const local = (hostname: string) =>
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "::1" ||
      hostname === "[::1]" ||
      hostname.endsWith(".localhost");
    if (!local(current.hostname) && local(destination.hostname)) {
      destination.protocol = current.protocol;
      destination.host = current.host;
    }
    destination.searchParams.set("trail", this.guide.id);
    destination.searchParams.set("release", this.release);

    if (window.location.href === destination.toString()) {
      this.state.reset();
      this.activateCurrentStep();
      return;
    }

    window.location.assign(destination.toString());
  }
}
