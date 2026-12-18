import { describe, expect, it } from "vitest";
import { parseGuideYaml, stringifyGuideYaml } from "./parse.js";

const GUIDE = {
  id: "PAY-1",
  title: "Pay",
  application: "demo-bank",
  release: "2026.08.26",
  status: "active" as const,
  start: { url: "http://localhost:3001/payments/new" },
  steps: [
    {
      id: "verify",
      action: "verify" as const,
      target: { text: "Ready" },
      instruction: "Verify readiness.",
    },
  ],
};

describe("guide YAML", () => {
  it("round-trips a guide through YAML", () => {
    const yaml = stringifyGuideYaml(GUIDE);
    const parsed = parseGuideYaml(yaml);

    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.guide).toEqual(GUIDE);
  });
});
