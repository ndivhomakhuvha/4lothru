import type { Database } from "./db.js";
import { newId, newToken } from "./auth.js";

export type MemberRole = "owner" | "admin" | "member";

export interface Member {
  userId: string;
  email: string;
  name: string | null;
  role: string;
  createdAt: string;
}

export interface Invite {
  id: string;
  email: string;
  role: string;
  token: string;
  expiresAt: string;
  acceptedAt: string | null;
  createdAt: string;
}

export function isAdminRole(role: string): boolean {
  return role === "owner" || role === "admin";
}

export async function listMembers(db: Database, workspaceId: string): Promise<Member[]> {
  return db.query<Member>(
    `SELECT m.user_id AS "userId", u.email, u.name, m.role, m.created_at AS "createdAt"
     FROM memberships m
     JOIN users u ON u.id = m.user_id
     WHERE m.workspace_id = $1
     ORDER BY m.created_at ASC`,
    [workspaceId],
  );
}

export async function listInvites(db: Database, workspaceId: string): Promise<Invite[]> {
  return db.query<Invite>(
    `SELECT id, email, role, token, expires_at AS "expiresAt", accepted_at AS "acceptedAt", created_at AS "createdAt"
     FROM invites
     WHERE workspace_id = $1 AND accepted_at IS NULL
     ORDER BY created_at DESC`,
    [workspaceId],
  );
}

export type InviteResult =
  | { kind: "member"; member: Member }
  | { kind: "invite"; invite: Invite };

export async function inviteMember(
  db: Database,
  workspaceId: string,
  email: string,
  role: MemberRole,
  inviterId: string,
): Promise<InviteResult> {
  const normalized = email.trim().toLowerCase();
  const [user] = await db.query<{ id: string; email: string; name: string | null }>(
    "SELECT id, email, name FROM users WHERE email = $1 LIMIT 1",
    [normalized],
  );

  if (user) {
    const [existing] = await db.query<{ role: string }>(
      "SELECT role FROM memberships WHERE user_id = $1 AND workspace_id = $2",
      [user.id, workspaceId],
    );
    if (existing) throw new Error("That user is already a member of this workspace.");

    await db.query("INSERT INTO memberships (user_id, workspace_id, role) VALUES ($1, $2, $3)", [
      user.id,
      workspaceId,
      role,
    ]);
    const [member] = await listMembers(db, workspaceId).then((members) =>
      members.filter((entry) => entry.userId === user.id),
    );
    return { kind: "member", member: member! };
  }

  const token = newToken(24);
  const inviteId = newId();
  await db.query(
    `INSERT INTO invites (id, workspace_id, email, role, token, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [inviteId, workspaceId, normalized, role, token, new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()],
  );
  const [invite] = await db.query<Invite>(
    `SELECT id, email, role, token, expires_at AS "expiresAt", accepted_at AS "acceptedAt", created_at AS "createdAt"
     FROM invites WHERE id = $1`,
    [inviteId],
  );
  return { kind: "invite", invite: invite! };
}

export async function acceptInvite(
  db: Database,
  token: string,
  user: { id: string; email: string },
): Promise<{ workspaceId: string } | null> {
  const [invite] = await db.query<{ id: string; workspace_id: string; email: string; role: string; expiresAt: string; acceptedAt: string | null }>(
    `SELECT id, workspace_id, email, role, expires_at AS "expiresAt", accepted_at AS "acceptedAt"
     FROM invites WHERE token = $1`,
    [token],
  );
  if (!invite || invite.acceptedAt) return null;
  if (new Date(invite.expiresAt).getTime() < Date.now()) return null;
  if (invite.email.toLowerCase() !== user.email.toLowerCase()) return null;

  await db.query(
    `INSERT INTO memberships (user_id, workspace_id, role) VALUES ($1, $2, $3)
     ON CONFLICT (user_id, workspace_id) DO UPDATE SET role = EXCLUDED.role`,
    [user.id, invite.workspace_id, invite.role],
  );
  await db.query("UPDATE invites SET accepted_at = now() WHERE id = $1", [invite.id]);
  return { workspaceId: invite.workspace_id };
}

export async function removeMember(db: Database, workspaceId: string, userId: string): Promise<boolean> {
  const rows = await db.query<{ user_id: string }>(
    "DELETE FROM memberships WHERE workspace_id = $1 AND user_id = $2 RETURNING user_id",
    [workspaceId, userId],
  );
  return rows.length > 0;
}

export async function countOwners(db: Database, workspaceId: string): Promise<number> {
  const [row] = await db.query<{ count: string }>(
    "SELECT COUNT(*)::text AS count FROM memberships WHERE workspace_id = $1 AND role = 'owner'",
    [workspaceId],
  );
  return Number(row?.count ?? 0);
}

export async function getMemberRole(db: Database, workspaceId: string, userId: string): Promise<string | null> {
  const [row] = await db.query<{ role: string }>(
    "SELECT role FROM memberships WHERE workspace_id = $1 AND user_id = $2",
    [workspaceId, userId],
  );
  return row?.role ?? null;
}
