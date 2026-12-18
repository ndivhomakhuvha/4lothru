import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Guide } from "@4lothru/guide-schema";
import { GuideState, resolveCheckpointIndex, resolveResumeIndex } from "./state.js";
import type { GuideCheckpoint } from "./session-storage.js";

function makeGuide(stepCount: number): Guide {
  return {
    id: "TEST-1",
    title: "Test",
    application: "demo",
    release: "2026.08.26",
    status: "active",
    start: { url: "http://localhost:3001" },
    steps: Array.from({ length: stepCount }, (_, i) => ({
      id: `step-${i}`,
      action: "verify" as const,
      target: { text: `Step ${i}` },
      instruction: `Instruction ${i}`,
    })),
  };
}

describe("GuideState", () => {
  it("starts at the first step", () => {
    const state = new GuideState(makeGuide(3));
    expect(state.currentIndex).toBe(0);
    expect(state.isFirst).toBe(true);
    expect(state.isLast).toBe(false);
  });

  it("advances with next() and stops at the last step", () => {
    const state = new GuideState(makeGuide(2));
    expect(state.next()).toBe(true);
    expect(state.isLast).toBe(true);
    expect(state.next()).toBe(false);
    expect(state.currentIndex).toBe(1);
  });

  it("goes back with back() and stops at the first step", () => {
    const state = new GuideState(makeGuide(3), 2);
    expect(state.back()).toBe(true);
    expect(state.currentIndex).toBe(1);
    expect(state.back()).toBe(true);
    expect(state.back()).toBe(false);
    expect(state.currentIndex).toBe(0);
  });

  it("clamps an out-of-range start index", () => {
    const state = new GuideState(makeGuide(2), 99);
    expect(state.currentIndex).toBe(1);
  });

  it("reset() returns to the first step", () => {
    const state = new GuideState(makeGuide(3), 2);
    state.reset();
    expect(state.currentIndex).toBe(0);
  });

  it("resumes a reordered guide by step ID", () => {
    const guide = makeGuide(3);
    const checkpoint: GuideCheckpoint = {
      release: guide.release,
      guideId: guide.id,
      stepIndex: 1,
      stepId: "step-1",
    };
    guide.steps.splice(0, 3, guide.steps[2]!, guide.steps[0]!, guide.steps[1]!);

    expect(resolveCheckpointIndex(guide, checkpoint)).toBe(2);
  });

  it("rejects a checkpoint for a removed step", () => {
    const guide = makeGuide(2);
    const checkpoint: GuideCheckpoint = {
      release: guide.release,
      guideId: guide.id,
      stepIndex: 1,
      stepId: "removed",
    };

    expect(resolveCheckpointIndex(guide, checkpoint)).toBeNull();
  });
});

function makeFormGuide(): Guide {
  return {
    id: "TEST-2",
    title: "Create a farm",
    application: "demo",
    release: "2026.08.26",
    status: "active",
    start: { url: "http://localhost:3001/farm" },
    steps: [
      { id: "open", action: "click", target: { role: "button", name: "Add Farm" }, instruction: "Open" },
      {
        id: "name",
        action: "input",
        target: { role: "textbox", name: "Farm name" },
        value: "MyFarm",
        instruction: "Type",
      },
      { id: "verify", action: "verify", target: { text: "MyFarm" }, instruction: "Verify" },
    ],
  };
}

describe("resolveResumeIndex", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("keeps the checkpoint when its target is still on screen", () => {
    document.body.innerHTML = `<button>Add Farm</button><input aria-label="Farm name" />`;
    expect(resolveResumeIndex(makeFormGuide(), 1)).toBe(1);
  });

  it("rewinds to the nearest earlier step that is still reachable after a refresh", () => {
    document.body.innerHTML = `<button>Add Farm</button>`;
    expect(resolveResumeIndex(makeFormGuide(), 1)).toBe(0);
  });

  it("does not rewind non-interaction steps whose target may load asynchronously", () => {
    document.body.innerHTML = `<button>Add Farm</button>`;
    expect(resolveResumeIndex(makeFormGuide(), 2)).toBe(2);
  });

  it("keeps the checkpoint when no earlier target is present yet", () => {
    expect(resolveResumeIndex(makeFormGuide(), 1)).toBe(1);
  });

  it("always starts at the first step when there is no earlier position", () => {
    expect(resolveResumeIndex(makeFormGuide(), 0)).toBe(0);
  });
});
