import { createHmac, timingSafeEqual } from "node:crypto";
import type { Guide, GuideCatalogEntry } from "@4lothru/guide-schema";
import { GuideSchema } from "@4lothru/guide-schema";
import type { Database } from "./db.js";

interface HostedGuideRow {
  data: Guide | string;
  status: string;
  supersededBy: GuideCatalogEntry["supersededBy"] | string | null;
  createdBy: string | null;
  visibility: string;
}

export interface HostedGuideRecord {
  guide: Guide;
  createdBy: string | null;
  visibility: "workspace" | "private";
}

export type GuideVisibility = "workspace" | "private";

function parseJson<T>(value: T | string | null | undefined): T | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return JSON.parse(value) as T;
  return value;
}

export interface GuideViewer {
  userId: string;
  isAdmin: boolean;
}

export async function listHostedGuides(
  db: Database,
  workspaceId: string,
  viewer?: GuideViewer,
): Promise<GuideCatalogEntry[]> {
  const filter = viewer && !viewer.isAdmin ? "AND (visibility = 'workspace' OR created_by = $2)" : "";
  const params: unknown[] = [workspaceId];
  if (filter) params.push(viewer!.userId);

  const rows = await db.query<HostedGuideRow>(
    `SELECT data, status, superseded_by AS "supersededBy", created_by AS "createdBy", visibility
     FROM guides WHERE workspace_id = $1 ${filter}
     ORDER BY release DESC, id ASC`,
    params,
  );

  return rows.flatMap((row) => {
    const guide = parseJson<Guide>(row.data);
    if (!guide) return [];
    const supersededBy = parseJson<GuideCatalogEntry["supersededBy"]>(row.supersededBy);
    return [
      {
        id: guide.id,
        title: guide.title,
        application: guide.application,
        release: guide.release,
        stepCount: guide.steps.length,
        startUrl: guide.start.url,
        status: row.status as GuideCatalogEntry["status"],
        visibility: row.visibility === "private" ? "private" : "workspace",
        ...(row.createdBy ? { createdBy: row.createdBy } : {}),
        ...(supersededBy ? { supersededBy } : {}),
      },
    ];
  });
}

export async function getHostedGuideRecord(
  db: Database,
  workspaceId: string,
  release: string,
  id: string,
): Promise<HostedGuideRecord | null> {
  const rows = await db.query<HostedGuideRow>(
    `SELECT data, status, superseded_by AS "supersededBy", created_by AS "createdBy", visibility
     FROM guides WHERE workspace_id = $1 AND release = $2 AND id = $3`,
    [workspaceId, release, id],
  );
  const row = rows[0];
  const guide = parseJson<Guide>(row?.data);
  if (!row || !guide) return null;
  return {
    guide: GuideSchema.parse(guide),
    createdBy: row.createdBy,
    visibility: row.visibility === "private" ? "private" : "workspace",
  };
}

export function canReadGuide(record: HostedGuideRecord, viewer?: GuideViewer): boolean {
  if (!viewer || viewer.isAdmin) return true;
  return record.visibility === "workspace" || record.createdBy === viewer.userId;
}

export async function getHostedGuide(
  db: Database,
  workspaceId: string,
  release: string,
  id: string,
): Promise<Guide | null> {
  return (await getHostedGuideRecord(db, workspaceId, release, id))?.guide ?? null;
}

export async function countHostedGuides(db: Database, workspaceId: string): Promise<number> {
  const [row] = await db.query<{ count: string }>(
    "SELECT COUNT(*)::text AS count FROM guides WHERE workspace_id = $1",
    [workspaceId],
  );
  return Number(row?.count ?? 0);
}

export async function saveHostedGuide(
  db: Database,
  workspaceId: string,
  guide: Guide,
  access: { createdBy?: string | null; visibility?: GuideVisibility } = {},
): Promise<"created" | "updated"> {
  const [existing] = await db.query<{ id: string }>(
    "SELECT id FROM guides WHERE workspace_id = $1 AND release = $2 AND id = $3",
    [workspaceId, guide.release, guide.id],
  );
  const data = JSON.stringify(guide);
  const visibility: GuideVisibility = access.visibility === "private" ? "private" : "workspace";

  await db.query(
    `INSERT INTO guides (workspace_id, id, release, title, application, data, status, superseded_by, created_by, visibility)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (workspace_id, release, id)
     DO UPDATE SET title = EXCLUDED.title, application = EXCLUDED.application, data = EXCLUDED.data,
                   status = EXCLUDED.status, superseded_by = EXCLUDED.superseded_by,
                   created_by = COALESCE(guides.created_by, EXCLUDED.created_by),
                   visibility = EXCLUDED.visibility, updated_at = now()`,
    [
      workspaceId,
      guide.id,
      guide.release,
      guide.title,
      guide.application,
      data,
      guide.status,
      guide.supersededBy ? JSON.stringify(guide.supersededBy) : null,
      access.createdBy ?? null,
      visibility,
    ],
  );
  return existing ? "updated" : "created";
}

export async function deleteHostedGuide(
  db: Database,
  workspaceId: string,
  release: string,
  id: string,
): Promise<boolean> {
  const rows = await db.query<{ id: string }>(
    "DELETE FROM guides WHERE workspace_id = $1 AND release = $2 AND id = $3 RETURNING id",
    [workspaceId, release, id],
  );
  return rows.length > 0;
}

export interface GuideTokenPayload {
  workspaceId: string;
  release: string;
  guideId: string;
  exp: number;
}

function sign(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

export function createGuideToken(
  payload: Omit<GuideTokenPayload, "exp">,
  secret: string,
  ttlSeconds = 60 * 60,
): string {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds })).toString(
    "base64url",
  );
  return `${body}.${sign(body, secret)}`;
}

export function verifyGuideToken(token: string, secret: string): GuideTokenPayload | null {
  const [body, signature] = token.split(".");
  if (!body || !signature) return null;

  const expected = sign(body, secret);
  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (actualBuffer.length !== expectedBuffer.length || !timingSafeEqual(actualBuffer, expectedBuffer)) return null;

  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as GuideTokenPayload;
    if (!payload.workspaceId || !payload.release || !payload.guideId) return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}
