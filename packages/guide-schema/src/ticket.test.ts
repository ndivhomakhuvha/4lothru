import { describe, expect, it } from "vitest";
import { GuideSchema } from "./guide.js";

const base = {
  id: "PAY-1245",
  title: "Create a Payment",
  application: "demo-bank",
  release: "2026.08.26",
  start: { url: "http://localhost:3001/payments/new" },
  steps: [{ id: "s1", action: "click", target: { testId: "submit" }, instruction: "Click." }],
};

describe("feature, ticket, and self-healing metadata", () => {
  it("accepts feature metadata, a ticket object, and target fingerprints", () => {
    const result = GuideSchema.safeParse({
      ...base,
      feature: "Payments",
      ticket: { id: "PAY-1245", url: "https://jira.example.com/browse/PAY-1245", system: "jira" },
      steps: [
        {
          id: "amount",
          action: "input",
          target: { label: "Amount", fingerprint: { tag: "input", role: "textbox", label: "Amount" } },
          value: "1000",
          instruction: "Enter 1000.",
        },
      ],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.feature).toBe("Payments");
      expect(result.data.ticket?.url).toBe("https://jira.example.com/browse/PAY-1245");
    }
  });

  it("accepts a ticket URL string and rejects unsafe URLs", () => {
    const asString = GuideSchema.safeParse({ ...base, ticket: "https://linear.app/team/issue/ABC-1" });
    expect(asString.success).toBe(true);
    if (asString.success) expect(asString.data.ticket?.url).toBe("https://linear.app/team/issue/ABC-1");

    expect(GuideSchema.safeParse({ ...base, ticket: "javascript:alert(1)" }).success).toBe(false);
  });
});
