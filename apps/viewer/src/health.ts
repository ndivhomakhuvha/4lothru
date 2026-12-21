import { listEvidenceRuns, mergeEvidenceRuns } from "./evidence";
import { loadSharedEvidenceRuns } from "./shared-evidence";

export interface GuideHealth {
  release: string;
  guideId: string;
  totalRuns: number;
  passedRuns: number;
  failedRuns: number;
  lastStatus: "running" | "passed" | "failed" | string;
  lastRunAt: string;
  lastFailedStep?: { stepId: string; detail?: string | null } | null;
}

export function healthKey(release: string, guideId: string): string {
  return `${release}:${guideId}`;
}

export function healthMap(entries: GuideHealth[]): Map<string, GuideHealth> {
  return new Map(entries.map((entry) => [healthKey(entry.release, entry.guideId), entry]));
}

/** Health is computed locally from saved evidence runs plus locally shared evidence files. */
export async function loadGuideHealth(): Promise<GuideHealth[]> {
  const local = await listEvidenceRuns();
  const shared = await loadSharedEvidenceRuns({}).catch(() => []);
  const runs = mergeEvidenceRuns(local, shared);
  const health = new Map<string, GuideHealth>();
  for (const run of runs) {
    const key = healthKey(run.release, run.guideId);
    let entry = health.get(key);
    if (!entry) {
      entry = {
        release: run.release,
        guideId: run.guideId,
        totalRuns: 0,
        passedRuns: 0,
        failedRuns: 0,
        lastStatus: run.status,
        lastRunAt: run.startedAt,
        lastFailedStep: null,
      };
      health.set(key, entry);
    }
    if (run.status === "running") continue;
    entry.totalRuns += 1;
    if (run.status === "passed") entry.passedRuns += 1;
    else entry.failedRuns += 1;
    if (!entry.lastFailedStep) {
      const failed = run.steps.find((step) => step.status === "failed");
      if (failed) entry.lastFailedStep = { stepId: failed.stepId, detail: failed.detail ?? null };
    }
  }
  return [...health.values()];
}

export function healthLabel(health?: GuideHealth): string {
  if (!health || health.totalRuns === 0) return "No evidence";
  if (health.lastStatus === "passed") return "Passed";
  if (health.lastStatus === "failed") return "Failed";
  if (health.lastStatus === "running") return "Running";
  return health.lastStatus;
}

export function healthClassName(health?: GuideHealth): string {
  if (!health || health.totalRuns === 0) return "health-none";
  if (health.lastStatus === "passed") return "health-passed";
  if (health.lastStatus === "failed") return "health-failed";
  if (health.lastStatus === "running") return "health-running";
  return "health-none";
}

export function healthDetail(health?: GuideHealth): string {
  if (!health || health.totalRuns === 0) return "No evidence runs recorded for this guide yet.";
  const runDate = new Date(health.lastRunAt).toLocaleString();
  const rate = health.totalRuns > 0 ? Math.round((health.passedRuns / health.totalRuns) * 100) : 0;
  const failedStep = health.lastFailedStep
    ? ` Last failed step: ${health.lastFailedStep.stepId}${health.lastFailedStep.detail ? ` — ${health.lastFailedStep.detail}` : ""}.`
    : "";
  return `${health.passedRuns}/${health.totalRuns} runs passed (${rate}%). Last run ${runDate}.${failedStep}`;
}
