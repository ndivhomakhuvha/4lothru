import { createServer } from "node:http";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";

const port = Number(process.env.RUN_SERVER_PORT ?? 8787);
const databasePath = resolve(process.env.RUN_DATABASE ?? ".data/runs.sqlite");
mkdirSync(dirname(databasePath), { recursive: true });

const database = new DatabaseSync(databasePath);
database.exec(`
  CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY,
    guide_id TEXT NOT NULL,
    release TEXT NOT NULL,
    recording_enabled INTEGER NOT NULL,
    total_steps INTEGER NOT NULL,
    url TEXT NOT NULL,
    status TEXT NOT NULL,
    started_at TEXT NOT NULL,
    completed_at TEXT,
    completion_event TEXT
  );
  CREATE TABLE IF NOT EXISTS run_steps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL,
    step_id TEXT NOT NULL,
    step_index INTEGER NOT NULL,
    status TEXT NOT NULL,
    detail TEXT,
    screenshot TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (run_id) REFERENCES runs(id)
  );
`);
try {
  database.exec("ALTER TABLE runs ADD COLUMN total_steps INTEGER NOT NULL DEFAULT 0");
} catch {
  // The column already exists.
}
try {
  database.exec("ALTER TABLE runs ADD COLUMN completion_event TEXT");
} catch {
  // The column already exists.
}

const json = (response, status, value) => {
  response.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  });
  response.end(JSON.stringify(value));
};

const readBody = async (request) => {
  let body = "";
  for await (const chunk of request) body += chunk;
  return body ? JSON.parse(body) : {};
};

const server = createServer(async (request, response) => {
  if (request.method === "OPTIONS") {
    json(response, 204, {});
    return;
  }

  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
  try {
    if (request.method === "POST" && url.pathname === "/api/runs") {
      const body = await readBody(request);
      const id = randomUUID();
      database
        .prepare(
          "INSERT INTO runs (id, guide_id, release, recording_enabled, total_steps, url, status, started_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .run(
          id,
          String(body.guideId ?? ""),
          String(body.release ?? ""),
          body.recordingEnabled === true ? 1 : 0,
          Number(body.totalSteps ?? 0),
          String(body.url ?? ""),
          "running",
          new Date().toISOString(),
        );
      json(response, 201, { id });
      return;
    }

    const eventMatch = url.pathname.match(/^\/api\/runs\/([^/]+)\/events$/);
    if (request.method === "POST" && eventMatch) {
      const runId = decodeURIComponent(eventMatch[1]);
      const body = await readBody(request);
      const now = new Date().toISOString();
      if (body.type === "step-started" || body.type === "step-passed" || body.type === "step-failed") {
        database
          .prepare(
            "INSERT INTO run_steps (run_id, step_id, step_index, status, detail, screenshot, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
          )
          .run(
            runId,
            String(body.stepId ?? ""),
            Number(body.stepIndex ?? 0),
            body.type === "step-passed" ? "passed" : body.type === "step-failed" ? "failed" : "running",
            body.detail ? String(body.detail) : null,
            body.screenshot ? String(body.screenshot) : null,
            now,
          );
      }
      if (body.type === "completed" || body.type === "exited") {
        const run = database.prepare("SELECT total_steps AS totalSteps FROM runs WHERE id = ?").get(runId);
        const passed = database
          .prepare("SELECT COUNT(DISTINCT step_index) AS count FROM run_steps WHERE run_id = ? AND status = 'passed'")
          .get(runId);
        const completedAllSteps = Number(run?.totalSteps ?? 0) > 0 && Number(passed?.count ?? 0) >= Number(run?.totalSteps);
        database
          .prepare("UPDATE runs SET status = ?, completed_at = ?, completion_event = ? WHERE id = ?")
          .run(body.type === "completed" && completedAllSteps ? "passed" : "failed", now, body.type, runId);
      } else if (body.type === "step-passed") {
        // Older SDK versions captured the screenshot before sending the final
        // step-passed event, so "completed" could arrive first and mark an
        // otherwise successful run as failed. If the run was completed and the
        // late event fills in the last step, correct the status.
        const run = database
          .prepare("SELECT total_steps AS totalSteps, completion_event AS completionEvent FROM runs WHERE id = ?")
          .get(runId);
        if (run?.completionEvent === "completed") {
          const passed = database
            .prepare("SELECT COUNT(DISTINCT step_index) AS count FROM run_steps WHERE run_id = ? AND status = 'passed'")
            .get(runId);
          const completedAllSteps =
            Number(run.totalSteps ?? 0) > 0 && Number(passed?.count ?? 0) >= Number(run.totalSteps);
          if (completedAllSteps) {
            database.prepare("UPDATE runs SET status = 'passed' WHERE id = ?").run(runId);
          }
        }
      }
      json(response, 204, {});
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/guides/health") {
      const rows = database
        .prepare(
          "SELECT release, guide_id AS guideId, status, started_at AS startedAt FROM runs ORDER BY started_at DESC",
        )
        .all();
      const health = new Map();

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

      const failedSteps = database
        .prepare(
          `SELECT r.release AS release, r.guide_id AS guideId, s.step_id AS stepId, s.detail AS detail
           FROM run_steps s
           JOIN runs r ON r.id = s.run_id
           WHERE s.status = 'failed'
           ORDER BY s.created_at DESC`,
        )
        .all();

      for (const step of failedSteps) {
        const entry = health.get(`${step.release}:${step.guideId}`);
        if (entry && !entry.lastFailedStep) {
          entry.lastFailedStep = { stepId: step.stepId, detail: step.detail };
        }
      }

      json(response, 200, [...health.values()]);
      return;
    }

    const guideRunsMatch = url.pathname.match(/^\/api\/guides\/([^/]+)\/([^/]+)\/runs$/);
    if (request.method === "GET" && guideRunsMatch) {
      const rows = database
        .prepare(
          "SELECT id, guide_id AS guideId, release, recording_enabled AS recordingEnabled, total_steps AS totalSteps, url, status, started_at AS startedAt, completed_at AS completedAt FROM runs WHERE release = ? AND guide_id = ? ORDER BY started_at DESC",
        )
        .all(decodeURIComponent(guideRunsMatch[1]), decodeURIComponent(guideRunsMatch[2]));
      json(response, 200, rows);
      return;
    }

    const runMatch = url.pathname.match(/^\/api\/runs\/([^/]+)$/);
    if (request.method === "DELETE" && runMatch) {
      const id = decodeURIComponent(runMatch[1]);
      database.prepare("DELETE FROM run_steps WHERE run_id = ?").run(id);
      database.prepare("DELETE FROM runs WHERE id = ?").run(id);
      json(response, 204, {});
      return;
    }

    if (request.method === "GET" && runMatch) {
      const id = decodeURIComponent(runMatch[1]);
      const run = database
        .prepare(
          "SELECT id, guide_id AS guideId, release, recording_enabled AS recordingEnabled, total_steps AS totalSteps, url, status, started_at AS startedAt, completed_at AS completedAt FROM runs WHERE id = ?",
        )
        .get(id);
      if (!run) {
        json(response, 404, { error: "Run not found" });
        return;
      }

      const steps = database
        .prepare(
          "SELECT step_id AS stepId, step_index AS stepIndex, status, detail, screenshot, created_at AS createdAt FROM run_steps WHERE run_id = ? ORDER BY step_index, created_at",
        )
        .all(id);
      json(response, 200, { ...run, steps });
      return;
    }

    json(response, 404, { error: "Not found" });
  } catch (error) {
    console.error(error);
    json(response, 400, { error: "Invalid request" });
  }
});

server.listen(port, () => {
  console.log(`4lothru run server listening on http://localhost:${port}`);
});

function shutdown() {
  server.close(() => database.close());
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
