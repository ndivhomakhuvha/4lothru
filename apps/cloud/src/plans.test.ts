import { describe, expect, it } from "vitest";
import { PLANS, hasActiveSubscription, resolvePlan, retentionCutoff } from "./plans.js";

describe("plans", () => {
  it("uses the requested plan only while the subscription is active", () => {
    expect(resolvePlan({ plan: "team", subscriptionStatus: "active" })).toEqual(PLANS.team);
    expect(resolvePlan({ plan: "team", subscriptionStatus: "trialing" })).toEqual(PLANS.team);
    expect(resolvePlan({ plan: "team", subscriptionStatus: "past_due" })).toEqual(PLANS.free);
    expect(resolvePlan({ plan: "enterprise", subscriptionStatus: "canceled" })).toEqual(PLANS.free);
  });

  it("treats unknown plans as free", () => {
    expect(resolvePlan({ plan: "unknown", subscriptionStatus: "active" })).toEqual(PLANS.free);
  });

  it("recognizes active subscription states", () => {
    expect(hasActiveSubscription("active")).toBe(true);
    expect(hasActiveSubscription("trialing")).toBe(true);
    expect(hasActiveSubscription("inactive")).toBe(false);
  });

  it("computes retention cutoffs", () => {
    const now = new Date("2026-01-31T00:00:00.000Z");
    expect(retentionCutoff(PLANS.free, now)).toBe("2026-01-24T00:00:00.000Z");
  });
});
