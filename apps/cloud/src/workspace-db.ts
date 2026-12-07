import { createHash } from "node:crypto";
import { createDatabase, migrate, type Database } from "./db.js";
import { DATA_SCHEMA_STATEMENTS } from "./schema.js";
import { decryptSecret, encryptSecret } from "./crypto.js";

export class WorkspaceDataError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "WorkspaceDataError";
  }
}

export interface WorkspaceDatabaseStatus {
  configured: boolean;
  status: "active" | "error" | null;
  schemaName: string | null;
  lastCheckedAt: string | null;
  lastError: string | null;
}

interface WorkspaceDatabaseRow {
  workspace_id: string;
  database_url_encrypted: string;
  schema_name: string;
  status: string;
  last_checked_at: string | null;
  last_error: string | null;
}

interface CacheEntry {
  signature: string;
  db: Database;
}

const cache = new Map<string, CacheEntry>();

export function workspaceSchemaName(workspaceId: string): string {
  const base = `_4lothru_${workspaceId.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`;
  if (base.length <= 63) return base;
  const suffix = createHash("sha256").update(workspaceId).digest("hex").slice(0, 8);
  return `${base.slice(0, 54)}_${suffix}`;
}

function quoteIdentifier(value: string): string {
  if (!/^[a-z_][a-z0-9_]*$/.test(value)) throw new Error(`Invalid database schema name: ${value}`);
  return `"${value}"`;
}

function assertPostgresUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new WorkspaceDataError(400, "Enter a valid PostgreSQL connection string.");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new WorkspaceDataError(400, "The database URL must start with postgres:// or postgresql://.");
  }
  if (!url.hostname || !url.pathname || url.pathname === "/") {
    throw new WorkspaceDataError(400, "The database URL must include a host and database name.");
  }
  return url;
}

function databaseTarget(value: string): string {
  const url = assertPostgresUrl(value);
  return `${url.hostname}:${url.port || "5432"}${url.pathname}`;
}

function redact(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "postgres://[redacted]");
}

function secret(): string {
  const value = process.env.WORKSPACE_DB_SECRET ?? "";
  if (!value) {
    throw new WorkspaceDataError(
      503,
      "Set WORKSPACE_DB_SECRET on the cloud API before connecting a workspace database.",
    );
  }
  return value;
}

async function rowFor(controlDb: Database, workspaceId: string): Promise<WorkspaceDatabaseRow | null> {
  const [row] = await controlDb.query<WorkspaceDatabaseRow>(
    `SELECT workspace_id, database_url_encrypted, schema_name, status,
            last_checked_at, last_error
     FROM workspace_databases WHERE workspace_id = $1 LIMIT 1`,
    [workspaceId],
  );
  return row ?? null;
}

export async function getWorkspaceDatabaseStatus(
  controlDb: Database,
  workspaceId: string,
): Promise<WorkspaceDatabaseStatus> {
  const row = await rowFor(controlDb, workspaceId);
  if (!row) {
    return { configured: false, status: null, schemaName: null, lastCheckedAt: null, lastError: null };
  }
  return {
    configured: true,
    status: row.status === "error" ? "error" : "active",
    schemaName: row.schema_name,
    lastCheckedAt: row.last_checked_at,
    lastError: row.last_error,
  };
}

/**
 * Returns the database holding guides and runs for a workspace.
 *
 * In local development a workspace without a configured database falls back to
 * the control database. In production the workspace must connect its own
 * database before storing test data.
 */
export async function getWorkspaceDataDatabase(
  controlDb: Database,
  workspaceId: string,
): Promise<Database> {
  const row = await rowFor(controlDb, workspaceId);
  if (!row) {
    if (process.env.NODE_ENV === "production") {
      throw new WorkspaceDataError(
        409,
        "This workspace has no database configured. An owner or admin can connect one in Settings.",
      );
    }
    return controlDb;
  }
  if (row.status !== "active") {
    throw new WorkspaceDataError(503, row.last_error ?? "The workspace database is unavailable.");
  }

  const signature = `${row.database_url_encrypted}:${row.schema_name}`;
  const cached = cache.get(workspaceId);
  if (cached?.signature === signature) return cached.db;

  const workspaceSecret = secret();
  let connectionString: string;
  try {
    connectionString = decryptSecret(row.database_url_encrypted, workspaceSecret);
  } catch {
    throw new WorkspaceDataError(503, "Stored workspace database credentials could not be decrypted.");
  }

  const db = await createDatabase({ databaseUrl: connectionString, schema: row.schema_name });
  if (cached) await cached.db.close().catch(() => undefined);
  cache.set(workspaceId, { signature, db });
  return db;
}

export async function closeWorkspaceDataDatabase(workspaceId: string): Promise<void> {
  const cached = cache.get(workspaceId);
  if (!cached) return;
  cache.delete(workspaceId);
  await cached.db.close().catch(() => undefined);
}

export async function resetWorkspaceDataDatabases(): Promise<void> {
  const entries = [...cache.values()];
  cache.clear();
  await Promise.all(entries.map((entry) => entry.db.close().catch(() => undefined)));
}

export async function testWorkspaceDatabase(databaseUrl: string): Promise<void> {
  assertPostgresUrl(databaseUrl);
  const db = await createDatabase({ databaseUrl });
  try {
    await db.query("SELECT 1");
  } catch (error) {
    throw new WorkspaceDataError(400, `Could not connect to the database: ${redact(error)}`);
  } finally {
    await db.close().catch(() => undefined);
  }
}

export async function provisionWorkspaceDatabase(
  controlDb: Database,
  workspaceId: string,
  databaseUrl: string,
  workspaceSecret = secret(),
): Promise<WorkspaceDatabaseStatus> {
  assertPostgresUrl(databaseUrl);
  const schemaName = workspaceSchemaName(workspaceId);
  const existing = await rowFor(controlDb, workspaceId);

  if (existing) {
    let currentUrl: string;
    try {
      currentUrl = decryptSecret(existing.database_url_encrypted, workspaceSecret);
    } catch {
      throw new WorkspaceDataError(409, "The existing workspace database credentials could not be read.");
    }
    if (databaseTarget(currentUrl) !== databaseTarget(databaseUrl)) {
      throw new WorkspaceDataError(
        409,
        "This workspace is already connected to a different database. Contact an operator to migrate it.",
      );
    }
  }

  const raw = await createDatabase({ databaseUrl });
  try {
    await raw.query("SELECT 1");
    await raw.exec(`CREATE SCHEMA IF NOT EXISTS ${quoteIdentifier(schemaName)}`);
  } catch (error) {
    throw new WorkspaceDataError(400, `Could not prepare the database: ${redact(error)}`);
  } finally {
    await raw.close().catch(() => undefined);
  }

  const tenant = await createDatabase({ databaseUrl, schema: schemaName });
  try {
    await migrate(tenant, DATA_SCHEMA_STATEMENTS);
    await copyWorkspaceData(controlDb, tenant, workspaceId);
  } catch (error) {
    if (error instanceof WorkspaceDataError) throw error;
    throw new WorkspaceDataError(500, `Could not copy workspace data: ${redact(error)}`);
  } finally {
    await tenant.close().catch(() => undefined);
  }

  const encrypted = encryptSecret(databaseUrl, workspaceSecret);
  await controlDb.query(
    `INSERT INTO workspace_databases
       (workspace_id, database_url_encrypted, schema_name, status, last_checked_at, last_error, updated_at)
     VALUES ($1, $2, $3, 'active', now(), NULL, now())
     ON CONFLICT (workspace_id) DO UPDATE SET
       database_url_encrypted = EXCLUDED.database_url_encrypted,
       schema_name = EXCLUDED.schema_name,
       status = 'active',
       last_checked_at = now(),
       last_error = NULL,
       updated_at = now()`,
    [workspaceId, encrypted, schemaName],
  );

  try {
    await removeCopiedWorkspaceData(controlDb, workspaceId);
  } catch (error) {
    await closeWorkspaceDataDatabase(workspaceId);
    throw new WorkspaceDataError(
      500,
      `The database is connected, but the old control-plane copy could not be removed: ${redact(error)}`,
    );
  }

  await closeWorkspaceDataDatabase(workspaceId);
  return getWorkspaceDatabaseStatus(controlDb, workspaceId);
}

async function countRows(db: Database, table: "guides" | "runs" | "run_steps", workspaceId?: string): Promise<number> {
  if (table === "run_steps") {
    const [row] = await db.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM run_steps s JOIN runs r ON r.id = s.run_id WHERE r.workspace_id = $1",
      [workspaceId],
    );
    return Number(row?.count ?? 0);
  }
  const [row] = await db.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM ${table} WHERE workspace_id = $1`,
    [workspaceId],
  );
  return Number(row?.count ?? 0);
}

export async function copyWorkspaceData(
  controlDb: Database,
  tenantDb: Database,
  workspaceId: string,
): Promise<void> {
  const guides = await controlDb.query<Record<string, unknown>>(
    `SELECT workspace_id, id, release, title, application, data, status, superseded_by,
            created_at, updated_at, created_by, visibility
     FROM guides WHERE workspace_id = $1`,
    [workspaceId],
  );
  const runs = await controlDb.query<Record<string, unknown>>(
    `SELECT id, workspace_id, guide_id, release, recording_enabled, total_steps, url, status,
            started_at, completed_at, completion_event
     FROM runs WHERE workspace_id = $1`,
    [workspaceId],
  );
  const steps = await controlDb.query<Record<string, unknown>>(
    `SELECT s.id, s.run_id, s.step_id, s.step_index, s.status, s.detail, s.screenshot, s.created_at
     FROM run_steps s JOIN runs r ON r.id = s.run_id WHERE r.workspace_id = $1`,
    [workspaceId],
  );

  await tenantDb.transaction(async (tx) => {
    for (const row of guides) {
      await tx.query(
        `INSERT INTO guides
           (workspace_id, id, release, title, application, data, status, superseded_by,
            created_at, updated_at, created_by, visibility)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT (workspace_id, release, id) DO NOTHING`,
        [
          row.workspace_id,
          row.id,
          row.release,
          row.title,
          row.application,
          row.data,
          row.status,
          row.superseded_by,
          row.created_at,
          row.updated_at,
          row.created_by,
          row.visibility,
        ],
      );
    }

    for (const row of runs) {
      await tx.query(
        `INSERT INTO runs
           (id, workspace_id, guide_id, release, recording_enabled, total_steps, url, status,
            started_at, completed_at, completion_event)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (id) DO NOTHING`,
        [
          row.id,
          row.workspace_id,
          row.guide_id,
          row.release,
          row.recording_enabled,
          row.total_steps,
          row.url,
          row.status,
          row.started_at,
          row.completed_at,
          row.completion_event,
        ],
      );
    }

    for (const row of steps) {
      await tx.query(
        `INSERT INTO run_steps
           (id, run_id, step_id, step_index, status, detail, screenshot, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (id) DO NOTHING`,
        [row.id, row.run_id, row.step_id, row.step_index, row.status, row.detail, row.screenshot, row.created_at],
      );
    }
  });

  const copied = {
    guides: await countRows(tenantDb, "guides", workspaceId),
    runs: await countRows(tenantDb, "runs", workspaceId),
    steps: await countRows(tenantDb, "run_steps", workspaceId),
  };
  const source = {
    guides: await countRows(controlDb, "guides", workspaceId),
    runs: await countRows(controlDb, "runs", workspaceId),
    steps: await countRows(controlDb, "run_steps", workspaceId),
  };
  if (copied.guides < source.guides || copied.runs < source.runs || copied.steps < source.steps) {
    throw new WorkspaceDataError(500, "The workspace data copy did not complete; nothing was removed from the control database.");
  }
}

export async function removeCopiedWorkspaceData(controlDb: Database, workspaceId: string): Promise<void> {
  await controlDb.transaction(async (tx) => {
    await tx.query("DELETE FROM guides WHERE workspace_id = $1", [workspaceId]);
    await tx.query(
      "DELETE FROM run_steps WHERE run_id IN (SELECT id FROM runs WHERE workspace_id = $1)",
      [workspaceId],
    );
    await tx.query("DELETE FROM runs WHERE workspace_id = $1", [workspaceId]);
  });
}
