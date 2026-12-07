import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveGuideRequest } from "./index.js";
import { saveActiveGuide } from "./session-storage.js";

const originalLocation = window.location;

function setLocation(url: string) {
  Object.defineProperty(window, "location", {
    value: new URL(url),
    writable: true,
    configurable: true,
  });
}

describe("resolveGuideRequest", () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(() => {
    sessionStorage.clear();
    Object.defineProperty(window, "location", { value: originalLocation, configurable: true });
  });

  it("returns null when no guide has been requested", () => {
    setLocation("http://localhost:3001/payments/new");
    expect(resolveGuideRequest({})).toBeNull();
  });

  it("builds a guide URL from query params", () => {
    setLocation("http://localhost:3001/payments/new?trail=PAY-1245&release=2026.08.26");
    const result = resolveGuideRequest({});
    expect(result).toEqual({
      url: "/guides/releases/2026.08.26/PAY-1245.json",
      guideId: "PAY-1245",
      release: "2026.08.26",
    });
  });

  it("respects a custom guideBaseUrl", () => {
    setLocation("http://localhost:3001/payments/new?trail=PAY-1245&release=2026.08.26");
    const result = resolveGuideRequest({ guideBaseUrl: "https://cdn.example.com/guides/" });
    expect(result?.url).toBe("https://cdn.example.com/guides/releases/2026.08.26/PAY-1245.json");
  });

  it("uses an explicit hosted guide URL from the query string", () => {
    setLocation("http://localhost:3001/payments/new?trail=PAY-1245&release=2026.08.26&guide=https%3A%2F%2Fcloud.example.com%2Fapi%2Fpublic%2Fguides%2Ftoken");
    expect(resolveGuideRequest({})).toEqual({
      url: "https://cloud.example.com/api/public/guides/token",
      guideId: "PAY-1245",
      release: "2026.08.26",
    });
  });

  it("prefers an explicit guideUrl override", () => {
    setLocation("http://localhost:3001/payments/new");
    const result = resolveGuideRequest({ guideUrl: "/custom/guide.json?trail=X&release=Y" });
    expect(result).toEqual({ url: "/custom/guide.json?trail=X&release=Y", guideId: "X", release: "Y" });
  });

  it("resumes the active guide when a login redirect dropped the query params", () => {
    setLocation("http://localhost:3001/after-login");
    saveActiveGuide({
      release: "2026.08.26",
      guideId: "PAY-1245",
      url: "/guides/releases/2026.08.26/PAY-1245.json",
    });

    expect(resolveGuideRequest({})).toEqual({
      url: "/guides/releases/2026.08.26/PAY-1245.json",
      guideId: "PAY-1245",
      release: "2026.08.26",
    });
  });

  it("does not resume when resume is disabled", () => {
    setLocation("http://localhost:3001/after-login");
    saveActiveGuide({
      release: "2026.08.26",
      guideId: "PAY-1245",
      url: "/guides/releases/2026.08.26/PAY-1245.json",
    });

    expect(resolveGuideRequest({ resume: false })).toBeNull();
  });

  it("prefers URL query params over a previously active guide", () => {
    setLocation("http://localhost:3001/payments/new?trail=PAY-1261&release=2026.08.26");
    saveActiveGuide({
      release: "2026.08.26",
      guideId: "PAY-1245",
      url: "/guides/releases/2026.08.26/PAY-1245.json",
    });

    expect(resolveGuideRequest({})?.guideId).toBe("PAY-1261");
  });
});
