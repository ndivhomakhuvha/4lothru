import { afterEach, describe, expect, it } from "vitest";
import {
  clearActiveGuide,
  clearCheckpoint,
  loadActiveGuide,
  loadCheckpoint,
  saveActiveGuide,
  saveCheckpoint,
} from "./session-storage.js";

const checkpoint = {
  release: "2026.08.26",
  guideId: "PAY-1245",
  stepIndex: 1,
  stepId: "beneficiary",
};

describe("session checkpoint storage", () => {
  afterEach(() => {
    sessionStorage.clear();
  });

  it("round-trips a step ID for reload resume", () => {
    saveCheckpoint(checkpoint);

    expect(loadCheckpoint(checkpoint.release, checkpoint.guideId)).toEqual(checkpoint);
  });

  it("clears legacy index-only checkpoints", () => {
    sessionStorage.setItem("trail:checkpoint", JSON.stringify({ ...checkpoint, stepId: undefined }));

    expect(loadCheckpoint(checkpoint.release, checkpoint.guideId)).toBeNull();
    expect(sessionStorage.getItem("trail:checkpoint")).toBeNull();
  });

  it("clears malformed checkpoints", () => {
    sessionStorage.setItem("trail:checkpoint", "{");

    expect(loadCheckpoint(checkpoint.release, checkpoint.guideId)).toBeNull();
    expect(sessionStorage.getItem("trail:checkpoint")).toBeNull();
  });

  it("clearCheckpoint removes a saved resume point", () => {
    saveCheckpoint(checkpoint);
    clearCheckpoint();

    expect(loadCheckpoint(checkpoint.release, checkpoint.guideId)).toBeNull();
  });
});

describe("session active guide storage", () => {
  const activeGuide = {
    release: "2026.08.26",
    guideId: "PAY-1245",
    url: "/guides/releases/2026.08.26/PAY-1245.json",
  };

  afterEach(() => {
    sessionStorage.clear();
  });

  it("round-trips the active guide so auth redirects can resume it", () => {
    saveActiveGuide(activeGuide);

    expect(loadActiveGuide()).toEqual(activeGuide);
  });

  it("clears malformed active guide records", () => {
    sessionStorage.setItem("trail:active-guide", JSON.stringify({ release: "2026.08.26" }));

    expect(loadActiveGuide()).toBeNull();
    expect(sessionStorage.getItem("trail:active-guide")).toBeNull();
  });

  it("clearActiveGuide removes a saved guide", () => {
    saveActiveGuide(activeGuide);
    clearActiveGuide();

    expect(loadActiveGuide()).toBeNull();
  });
});