import { afterEach, describe, expect, it } from "vitest";
import {
  canAuthorLocally,
  configureViewerRuntime,
  isLocalHostname,
  resetViewerRuntime,
  resolveGuideStartUrl,
  viewerBaseUrl,
} from "./runtime";

const originalLocation = window.location;

function setLocation(href: string): void {
  Object.defineProperty(window, "location", {
    value: new URL(href),
    writable: true,
    configurable: true,
  });
}

afterEach(() => {
  Object.defineProperty(window, "location", { value: originalLocation, writable: true, configurable: true });
  resetViewerRuntime();
});

describe("viewer deployment environment", () => {
  it("only allows authoring in local development for the embedded viewer", () => {
    configureViewerRuntime({ embedded: true });
    setLocation("http://localhost:4200/4lothru");
    expect(canAuthorLocally()).toBe(true);
    setLocation("http://127.0.0.1:4200/4lothru");
    expect(canAuthorLocally()).toBe(true);
    setLocation("https://test.example.com/4lothru");
    expect(canAuthorLocally()).toBe(false);
    expect(isLocalHostname("test.example.com")).toBe(false);
    expect(isLocalHostname("localhost")).toBe(true);

    configureViewerRuntime({ embedded: false });
    setLocation("https://viewer.example.com/");
    expect(canAuthorLocally()).toBe(true);
  });

  it("rewrites guide start URLs to the deployed environment origin but keeps path, query, and hash", () => {
    configureViewerRuntime({ embedded: true });
    setLocation("https://test.example.com/4lothru");
    const url = resolveGuideStartUrl("http://localhost:4200/farm/123?tab=finances#top");
    expect(url.toString()).toBe("https://test.example.com/farm/123?tab=finances#top");

    const oldEnvironment = resolveGuideStartUrl("https://old-staging.example.com/farm");
    expect(oldEnvironment.toString()).toBe("https://test.example.com/farm");
  });

  it("keeps the standalone viewer's configured guide target origin", () => {
    configureViewerRuntime({ embedded: false });
    setLocation("http://localhost:5173/g/2026.08.26/PAY-1245");
    const url = resolveGuideStartUrl("http://localhost:3001/payments/new");
    expect(url.toString()).toBe("http://localhost:3001/payments/new");
  });

  it("builds the embedded viewer return URL under its configured path prefix", () => {
    configureViewerRuntime({ embedded: true, viewerBasePath: "/4lothru" });
    setLocation("https://test.example.com/farm");
    expect(viewerBaseUrl()).toBe("https://test.example.com/4lothru");
  });
});
