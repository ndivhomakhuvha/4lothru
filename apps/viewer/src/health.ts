import { apiFetch } from "./cloud";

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

/** The run API is optional in local development; never block the catalog when it is down. */
export async function loadGuideHealth(): Promise<GuideHealth[]> {
  try {
    const response = await apiFetch("/api/guides/health");
    if (!response.ok) return [];
    const value = (await response.json()) as unknown;
    return Array.isArray(value) ? (value as GuideHealth[]) : [];
  } catch {
    return [];
  }
}

export function healthLabel(health?: GuideHealth): string {
  if (!health) return "No runs";
  if (health.lastStatus === "passed") return "Passed";
  if (health.lastStatus === "failed") return "Failed";
  if (health.lastStatus === "running") return "Running";
  return health.lastStatus;
}

export function healthClassName(health?: GuideHealth): string {
  if (!health) return "health-none";
  if (health.lastStatus === "passed") return "health-passed";
  if (health.lastStatus === "failed") return "health-failed";
  if (health.lastStatus === "running") return "health-running";
  return "health-none";
}

export function healthDetail(health?: GuideHealth): string {
  if (!health) return "No test runs recorded for this guide yet.";
  const runDate = new Date(health.lastRunAt).toLocaleString();
  const rate = health.totalRuns > 0 ? Math.round((health.passedRuns / health.totalRuns) * 100) : 0;
  const failedStep = health.lastFailedStep
    ? ` Last failed step: ${health.lastFailedStep.stepId}${health.lastFailedStep.detail ? ` — ${health.lastFailedStep.detail}` : ""}.`
    : "";
  return `${health.passedRuns}/${health.totalRuns} runs passed (${rate}%). Last run ${runDate}.${failedStep}`;
}
