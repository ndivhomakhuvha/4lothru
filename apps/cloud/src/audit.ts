import type { Database } from "./db.js";
import { newId } from "./auth.js";

export interface AuditEntry {
  id: string;
  action: string;
  target: string | null;
  detail: Record<string, unknown> | null;
  createdAt: string;
  userId: string | null;
  userEmail: string | null;
}

export async function recordAudit(
  db: Database,
  input: {
    workspaceId: string;
    userId?: string | null;
    action: string;
    target?: string | null;
    detail?: Record<string, unknown> | null;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO audit_logs (id, workspace_id, user_id, action, target, detail)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      newId(),
      input.workspaceId,
      input.userId ?? null,
      input.action,
      input.target ?? null,
      input.detail ? JSON.stringify(input.detail) : null,
    ],
  );
}

export async function listAudit(db: Database, workspaceId: string, limit = 100): Promise<AuditEntry[]> {
  const rows = await db.query<AuditEntry & { detail: Record<string, unknown> | string | null }>(
    `SELECT a.id, a.action, a.target, a.detail, a.created_at AS "createdAt",
            a.user_id AS "userId", u.email AS "userEmail"
     FROM audit_logs a
     LEFT JOIN users u ON u.id = a.user_id
     WHERE a.workspace_id = $1
     ORDER BY a.created_at DESC
     LIMIT $2`,
    [workspaceId, Math.min(Math.max(limit, 1), 500)],
  );

  return rows.map((row) => ({
    ...row,
    detail:
      row.detail === null
        ? null
        : typeof row.detail === "string"
          ? (JSON.parse(row.detail) as Record<string, unknown>)
          : row.detail,
  }));
}
