import type { Database } from "./db.js";
import { newId } from "./auth.js";

export interface CreateRunInput {
  guideId: string;
  release: string;
  recordingEnabled: boolean;
  totalSteps: number;
  url: string;
}

export interface IngestEvent {
  type: "step-started" | "step-passed" | "step-failed" | "completed" | "exited";
  stepId?: string;
  stepIndex?: number;
  detail?: string;
  screenshot?: string;
}

export interface RunSummary {
  id: string;
  guideId: string;
  release: string;
  recordingEnabled: boolean;
  totalSteps: number;
  url: string;
  status: string;
  startedAt: string;
  completedAt: string | null;
}

export interface RunStepRecord {
  stepId: string;
  stepIndex: number;
  status: string;
  detail: string | null;
  screenshot: string | null;
  createdAt: string;
}

export interface GuideHealth {
  release: string;
  guideId: string;
  totalRuns: number;
  passedRuns: number;
  failedRuns: number;
  lastStatus: string;
  lastRunAt: string;
  lastFailedStep: { stepId: string; detail: string | null } | null;
}

export async function createRun(db: Database, workspaceId: string, input: CreateRunInput): Promise<string> {
  const runId = newId();
  await db.query(
    `INSERT INTO runs (id, workspace_id, guide_id, release, recording_enabled, total_steps, url, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'running')`,
    [
      runId,
      workspaceId,
      input.guideId,
      input.release,
      input.recordingEnabled,
      input.totalSteps,
      input.url,
    ],
  );
  return runId;
}

export async function ingestRunEvent(
  db: Database,
  workspaceId: string,
  runId: string,
  event: IngestEvent,
): Promise<boolean> {
  const [run] = await db.query<{ totalSteps: number; completionEvent: string | null }>(
    `SELECT total_steps AS "totalSteps", completion_event AS "completionEvent"
     FROM runs WHERE id = $1 AND workspace_id = $2`,
    [runId, workspaceId],
  );
  if (!run) return false;

  if (event.type === "step-started" || event.type === "step-passed" || event.type === "step-failed") {
    await db.query(
      `INSERT INTO run_steps (id, run_id, step_id, step_index, status, detail, screenshot)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        newId(),
        runId,
        event.stepId ?? "",
        event.stepIndex ?? 0,
        event.type === "step-passed" ? "passed" : event.type === "step-failed" ? "failed" : "running",
        event.detail ?? null,
        event.screenshot ?? null,
      ],
    );
  }

  if (event.type === "completed" || event.type === "exited") {
    const [passed] = await db.query<{ count: string }>(
      "SELECT COUNT(DISTINCT step_index)::text AS count FROM run_steps WHERE run_id = $1 AND status = 'passed'",
      [runId],
    );
    const completedAllSteps = run.totalSteps > 0 && Number(passed?.count ?? 0) >= run.totalSteps;
    await db.query(
      `UPDATE runs SET status = $1, completed_at = now(), completion_event = $2 WHERE id = $3 AND workspace_id = $4`,
      [event.type === "completed" && completedAllSteps ? "passed" : "failed", event.type, runId, workspaceId],
    );
  } else if (event.type === "step-passed" && run.completionEvent === "completed") {
    // A late step-passed event can arrive after completion; restore the status
    // when it fills in the final step (the same race the local runner handles).
    const [passed] = await db.query<{ count: string }>(
      "SELECT COUNT(DISTINCT step_index)::text AS count FROM run_steps WHERE run_id = $1 AND status = 'passed'",
      [runId],
    );
    if (run.totalSteps > 0 && Number(passed?.count ?? 0) >= run.totalSteps) {
      await db.query("UPDATE runs SET status = 'passed' WHERE id = $1 AND workspace_id = $2", [runId, workspaceId]);
    }
  }

  return true;
}

export async function getRun(
  db: Database,
  workspaceId: string,
  runId: string,
): Promise<(RunSummary & { steps: RunStepRecord[] }) | null> {
  const [run] = await db.query<RunSummary>(
    `SELECT id, guide_id AS "guideId", release, recording_enabled AS "recordingEnabled",
            total_steps AS "totalSteps", url, status, started_at AS "startedAt", completed_at AS "completedAt"
     FROM runs WHERE id = $1 AND workspace_id = $2`,
    [runId, workspaceId],
  );
  if (!run) return null;

  const steps = await db.query<RunStepRecord>(
    `SELECT step_id AS "stepId", step_index AS "stepIndex", status, detail, screenshot, created_at AS "createdAt"
     FROM run_steps WHERE run_id = $1 ORDER BY step_index, created_at`,
    [runId],
  );
  return { ...run, steps };
}

export async function deleteRun(db: Database, workspaceId: string, runId: string): Promise<boolean> {
  const rows = await db.query<{ id: string }>(
    "DELETE FROM runs WHERE id = $1 AND workspace_id = $2 RETURNING id",
    [runId, workspaceId],
  );
  return rows.length > 0;
}

export async function listGuideRuns(
  db: Database,
  workspaceId: string,
  release: string,
  guideId: string,
  cutoff: string,
): Promise<RunSummary[]> {
  return db.query<RunSummary>(
    `SELECT id, guide_id AS "guideId", release, recording_enabled AS "recordingEnabled",
            total_steps AS "totalSteps", url, status, started_at AS "startedAt", completed_at AS "completedAt"
     FROM runs
     WHERE workspace_id = $1 AND release = $2 AND guide_id = $3 AND started_at >= $4
     ORDER BY started_at DESC`,
    [workspaceId, release, guideId, cutoff],
  );
}

export async function listGuideHealth(
  db: Database,
  workspaceId: string,
  cutoff: string,
): Promise<GuideHealth[]> {
  const rows = await db.query<{ release: string; guideId: string; status: string; startedAt: string }>(
    `SELECT release, guide_id AS "guideId", status, started_at AS "startedAt"
     FROM runs
     WHERE workspace_id = $1 AND started_at >= $2
     ORDER BY started_at DESC`,
    [workspaceId, cutoff],
  );

  const health = new Map<string, GuideHealth>();
  for (const row of rows) {
    const key = `${row.release}:${row.guideId}`;
    let entry = health.get(key);
    if (!entry) {
      entry = {
        release: row.release,
        guideId: row.guideId,
        totalRuns: 0,
        passedRuns: 0,
        failedRuns: 0,
        lastStatus: row.status,
        lastRunAt: row.startedAt,
        lastFailedStep: null,
      };
      health.set(key, entry);
    }
    entry.totalRuns += 1;
    if (row.status === "passed") entry.passedRuns += 1;
    else if (row.status === "failed") entry.failedRuns += 1;
  }

  const failedSteps = await db.query<{ release: string; guideId: string; stepId: string; detail: string | null }>(
    `SELECT r.release, r.guide_id AS "guideId", s.step_id AS "stepId", s.detail
     FROM run_steps s
     JOIN runs r ON r.id = s.run_id
     WHERE r.workspace_id = $1 AND r.started_at >= $2 AND s.status = 'failed'
     ORDER BY s.created_at DESC`,
    [workspaceId, cutoff],
  );

  for (const step of failedSteps) {
    const entry = health.get(`${step.release}:${step.guideId}`);
    if (entry && !entry.lastFailedStep) {
      entry.lastFailedStep = { stepId: step.stepId, detail: step.detail };
    }
  }

  return [...health.values()];
}

export async function countRuns(db: Database, workspaceId: string, cutoff: string): Promise<number> {
  const [row] = await db.query<{ count: string }>(
    "SELECT COUNT(*)::text AS count FROM runs WHERE workspace_id = $1 AND started_at >= $2",
    [workspaceId, cutoff],
  );
  return Number(row?.count ?? 0);
}
