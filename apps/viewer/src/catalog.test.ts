import { describe, expect, it } from "vitest";
import type { GuideSummary } from "./catalog";
import { groupGuidesByFeature, guideFeatureName } from "./catalog";

function guide(overrides: Partial<GuideSummary> & Pick<GuideSummary, "id" | "title">): GuideSummary {
  return {
    application: "browz",
    release: "2026.06.12",
    stepCount: 1,
    startUrl: "/",
    status: "active",
    ...overrides,
  };
}

describe("feature grouping", () => {
  it("groups multiple scenarios under the same feature", () => {
    const groups = groupGuidesByFeature([
      guide({ id: "create-farm", title: "Create farm", feature: "Farm management" }),
      guide({ id: "edit-farm", title: "Edit farm", feature: "Farm management" }),
      guide({ id: "record-weight", title: "Record weight", feature: "Weight" }),
    ]);

    expect(groups.map((group) => group.name)).toEqual(["Farm management", "Weight"]);
    expect(groups[0]?.guides.map((entry) => entry.id)).toEqual(["create-farm", "edit-farm"]);
    expect(groups[1]?.guides.map((entry) => entry.id)).toEqual(["record-weight"]);
  });

  it("falls back to the guide title when no feature is set", () => {
    const entry = guide({ id: "create-farm", title: "Create farm" });
    expect(guideFeatureName(entry)).toBe("Create farm");
    expect(groupGuidesByFeature([entry])).toEqual([{ name: "Create farm", guides: [entry] }]);
  });
});
