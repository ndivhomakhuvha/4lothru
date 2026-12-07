import { afterEach, describe, expect, it, vi } from "vitest";
import { createDatabase, migrate } from "./db.js";
import { DATA_SCHEMA_STATEMENTS, SCHEMA_STATEMENTS } from "./schema.js";
import {
  copyWorkspaceData,
  getWorkspaceDataDatabase,
  removeCopiedWorkspaceData,
  workspaceSchemaName,
  WorkspaceDataError,
} from "./workspace-db.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("workspaceSchemaName", () => {
  it("creates a deterministic, safe schema name", () => {
    const name = workspaceSchemaName("3fd7dc8a-bef6-417e-9f9e-10036fb74ce3");
    expect(name).toBe("_4lothru_3fd7dc8a_bef6_417e_9f9e_10036fb74ce3");
    expect(name).toMatch(/^[a-z_][a-z0-9_]*$/);
    expect(name.length).toBeLessThanOrEqual(63);
    expect(workspaceSchemaName("3fd7dc8a-bef6-417e-9f9e-10036fb74ce3")).toBe(name);
  });
});

describe("workspace data migration", () => {
  it("copies guides and runs into the tenant schema, then removes the control copy", async () => {
    const controlDb = await createDatabase({ memory: true });
    const tenantDb = await createDatabase({ memory: true, schema: "_4lothru_test" });
    await migrate(controlDb, SCHEMA_STATEMENTS);
    await migrate(tenantDb, DATA_SCHEMA_STATEMENTS);

    try {
      await controlDb.query("INSERT INTO workspaces (id, name, slug) VALUES ($1, $2, $3)", ["ws-1", "QA", "qa"]);
      await controlDb.query(
        `INSERT INTO guides (workspace_id, id, release, title, application, data)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        ["ws-1", "GUIDE-1", "2026.08.26", "Guide", "demo", JSON.stringify({ id: "GUIDE-1" })],
      );
      await controlDb.query(
        `INSERT INTO runs (id, workspace_id, guide_id, release, total_steps, url, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        ["run-1", "ws-1", "GUIDE-1", "2026.08.26", 1, "http://localhost:3001", "completed"],
      );
      await controlDb.query(
        `INSERT INTO run_steps (id, run_id, step_id, step_index, status)
         VALUES ($1, $2, $3, $4, $5)`,
        ["step-1", "run-1", "verify", 0, "passed"],
      );

      await copyWorkspaceData(controlDb, tenantDb, "ws-1");

      const [tenantCounts] = await tenantDb.query<{ guides: string; runs: string; steps: string }>(
        `SELECT
           (SELECT COUNT(*)::text FROM guides) AS guides,
           (SELECT COUNT(*)::text FROM runs) AS runs,
           (SELECT COUNT(*)::text FROM run_steps) AS steps`,
      );
      expect(tenantCounts).toEqual({ guides: "1", runs: "1", steps: "1" });

      await removeCopiedWorkspaceData(controlDb, "ws-1");
      const [controlCounts] = await controlDb.query<{ guides: string; runs: string; steps: string }>(
        `SELECT
           (SELECT COUNT(*)::text FROM guides WHERE workspace_id = $1) AS guides,
           (SELECT COUNT(*)::text FROM runs WHERE workspace_id = $1) AS runs,
           (SELECT COUNT(*)::text FROM run_steps) AS steps`,
        ["ws-1"],
      );
      expect(controlCounts).toEqual({ guides: "0", runs: "0", steps: "0" });
    } finally {
      await controlDb.close();
      await tenantDb.close();
    }
  });
});

describe("getWorkspaceDataDatabase", () => {
  it("falls back to the control database outside production", async () => {
    const controlDb = await createDatabase({ memory: true });
    await migrate(controlDb, SCHEMA_STATEMENTS);

    try {
      const dataDb = await getWorkspaceDataDatabase(controlDb, "workspace-without-database");
      expect(dataDb).toBe(controlDb);
    } finally {
      await controlDb.close();
    }
  });

  it("requires a workspace database in production", async () => {
    const controlDb = await createDatabase({ memory: true });
    await migrate(controlDb, SCHEMA_STATEMENTS);
    vi.stubEnv("NODE_ENV", "production");

    try {
      await expect(getWorkspaceDataDatabase(controlDb, "workspace-without-database")).rejects.toMatchObject({
        status: 409,
      } satisfies Partial<WorkspaceDataError>);
    } finally {
      await controlDb.close();
    }
  });
});
