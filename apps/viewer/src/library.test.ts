import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Guide } from "@4lothru/guide-schema";
import {
  getLocalGuide,
  loadLocalGuides,
  loadTicketLink,
  removeLocalRelease,
  renameLocalRelease,
  saveLocalGuide,
  saveTicketLink,
} from "./library";

function guide(overrides: Partial<Guide> = {}): Guide {
  return {
    id: "PAY-1",
    title: "Pay",
    application: "demo-bank",
    release: "2026.08.26",
    status: "active",
    start: { url: "http://localhost:3001/payments/new" },
    steps: [
      {
        id: "verify",
        action: "verify",
        target: { text: "Ready" },
        instruction: "Verify readiness.",
      },
    ],
    ...overrides,
  };
}

describe("local guide library", () => {
  beforeEach(() => {
    const values = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
      removeItem: (key: string) => void values.delete(key),
      clear: () => values.clear(),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("renames a release across local guides, supersededBy references, and tickets", () => {
    saveLocalGuide(guide());
    saveLocalGuide(
      guide({
        id: "PAY-2",
        release: "2026.07.01",
        status: "superseded",
        supersededBy: { release: "2026.08.26", id: "PAY-1" },
      }),
    );
    saveTicketLink("2026.08.26", "PAY-1", { id: "PAY-1", url: "https://jira.example.com/browse/PAY-1" });

    expect(renameLocalRelease("2026.08.26", "2026.09.01")).toBe(true);
    expect(getLocalGuide("2026.08.26", "PAY-1")).toBeNull();
    expect(getLocalGuide("2026.09.01", "PAY-1")).not.toBeNull();
    expect(loadTicketLink("2026.08.26", "PAY-1")).toBeNull();
    expect(loadTicketLink("2026.09.01", "PAY-1")?.id).toBe("PAY-1");

    const updated = loadLocalGuides().find((entry) => entry.id === "PAY-2");
    expect(updated?.supersededBy).toEqual({ release: "2026.09.01", id: "PAY-1" });
  });

  it("removes local guides and ticket links for a deleted release", () => {
    saveLocalGuide(guide());
    saveLocalGuide(guide({ id: "PAY-2", release: "2026.07.01" }));
    saveTicketLink("2026.08.26", "PAY-1", { id: "PAY-1" });

    expect(removeLocalRelease("2026.08.26")).toBe(true);
    expect(getLocalGuide("2026.08.26", "PAY-1")).toBeNull();
    expect(loadTicketLink("2026.08.26", "PAY-1")).toBeNull();
    expect(loadLocalGuides().map((entry) => entry.id)).toEqual(["PAY-2"]);
  });
});
