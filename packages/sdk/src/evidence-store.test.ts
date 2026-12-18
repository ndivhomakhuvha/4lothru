import { beforeEach, describe, expect, it } from "vitest";
import type { EvidenceRun } from "../../guide-schema/src/index.js";
import {
  deleteEvidenceRun,
  getEvidenceRun,
  listEvidenceRuns,
  resetMemoryEvidenceStore,
  saveEvidenceRun,
} from "./evidence-store.js";

function run(id: string, overrides: Partial<EvidenceRun> = {}): EvidenceRun {
  return {
    id,
    guideId: "PAY-1245",
    release: "2026.08.26",
    feature: "Payments",
    status: "passed",
    startedAt: "2026-09-01T10:00:00.000Z",
    steps: [{ stepId: "amount", stepIndex: 0, status: "passed", screenshot: "data:image/jpeg;base64,abc" }],
    ...overrides,
  };
}

describe("evidence store", () => {
  beforeEach(() => resetMemoryEvidenceStore());

  it("saves, lists, filters, and deletes evidence runs", async () => {
    await saveEvidenceRun(run("run-1"));
    await saveEvidenceRun(run("run-2", { guideId: "PAY-1261", startedAt: "2026-09-02T10:00:00.000Z" }));

    expect((await getEvidenceRun("run-1"))?.steps[0]?.screenshot).toBe("data:image/jpeg;base64,abc");
    expect((await listEvidenceRuns({ guideId: "PAY-1245" })).map((item) => item.id)).toEqual(["run-1"]);

    await deleteEvidenceRun("run-1");
    expect(await getEvidenceRun("run-1")).toBeNull();
  });
});
