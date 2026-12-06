import { describe, expect, it } from "vitest";
import { resolveRunTargets } from "./run-config.js";

describe("resolveRunTargets", () => {
  it("routes run history through the viewer's API on localhost", () => {
    expect(resolveRunTargets({ hostname: "localhost" })).toEqual({
      apiUrl: "http://localhost:5173/api",
      viewerUrl: "http://localhost:5173",
    });
  });

  it("derives the API from an explicit viewer URL", () => {
    expect(resolveRunTargets({ runViewerUrl: "https://guides.example.com/" })).toEqual({
      apiUrl: "https://guides.example.com/api",
      viewerUrl: "https://guides.example.com/",
    });
  });

  it("keeps an explicit run API and strips a trailing slash", () => {
    expect(resolveRunTargets({ runApiUrl: "https://api.example.com/runs/", hostname: "localhost" })).toEqual({
      apiUrl: "https://api.example.com/runs",
      viewerUrl: "http://localhost:5173",
    });
  });

  it("falls back to the app origin outside local development", () => {
    expect(resolveRunTargets({ hostname: "app.example.com" })).toEqual({
      apiUrl: "/api",
      viewerUrl: undefined,
    });
  });
});
