import { describe, expect, it } from "vitest";
import { resolveRunTargets } from "./run-config.js";

describe("resolveRunTargets", () => {
  it("uses the viewer on localhost during local development", () => {
    expect(resolveRunTargets({ hostname: "localhost" })).toEqual({
      viewerUrl: "http://localhost:5173",
    });
  });

  it("keeps an explicit viewer URL", () => {
    expect(resolveRunTargets({ runViewerUrl: "https://guides.example.com/" })).toEqual({
      viewerUrl: "https://guides.example.com/",
    });
  });

  it("returns no viewer URL outside local development", () => {
    expect(resolveRunTargets({ hostname: "app.example.com" })).toEqual({
      viewerUrl: undefined,
    });
  });
});
