import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadCheckConfig, rewriteStartUrl } from "./check.js";

const tempDirectories: string[] = [];

afterEach(() => {
  for (const directory of tempDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("rewriteStartUrl", () => {
  it("moves the guide path onto the target origin", () => {
    const url = rewriteStartUrl("http://localhost:3001/payments/new?tab=card#amount", "https://staging.example.com");

    expect(url.toString()).toBe("https://staging.example.com/payments/new?tab=card#amount");
  });

  it("keeps a base path prefix from the target environment", () => {
    const url = rewriteStartUrl("http://localhost:3001/payments/new", "https://staging.example.com/app/");

    expect(url.toString()).toBe("https://staging.example.com/app/payments/new");
  });

  it("preserves the root path", () => {
    const url = rewriteStartUrl("http://localhost:4200/farm", "https://staging.example.com");

    expect(url.toString()).toBe("https://staging.example.com/farm");
  });

  it("resolves relative start URLs against the target environment", () => {
    const url = rewriteStartUrl("/payments/new", "https://staging.example.com/app/");

    expect(url.toString()).toBe("https://staging.example.com/app/payments/new");
  });
});

describe("loadCheckConfig", () => {
  it("returns an empty config when the file is missing", () => {
    const directory = mkdtempSync(path.join(tmpdir(), "trail-check-"));
    tempDirectories.push(directory);

    expect(loadCheckConfig(directory)).toEqual({});
  });

  it("reads the application and URLs from 4lothru.config.json", () => {
    const directory = mkdtempSync(path.join(tmpdir(), "trail-check-"));
    tempDirectories.push(directory);
    writeFileSync(
      path.join(directory, "4lothru.config.json"),
      JSON.stringify({
        application: "demo-bank",
        baseUrl: "https://staging.example.com",
        guideBaseUrl: "https://staging.example.com/guides",
        nightlyScan: true,
      }),
    );

    expect(loadCheckConfig(directory)).toEqual({
      application: "demo-bank",
      baseUrl: "https://staging.example.com",
      guideBaseUrl: "https://staging.example.com/guides",
    });
  });

  it("reports malformed config files", () => {
    const directory = mkdtempSync(path.join(tmpdir(), "trail-check-"));
    tempDirectories.push(directory);
    writeFileSync(path.join(directory, "4lothru.config.json"), "{not json");

    expect(() => loadCheckConfig(directory)).toThrow(/not valid JSON/);
  });
});
