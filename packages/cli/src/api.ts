import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import {
  EvidenceRunSchema,
  parseGuideYaml,
  type EvidenceRun,
  type GuideValidationIssue,
} from "@4lothru/guide-schema";

export interface ApiServerOptions {
  cwd?: string;
  port?: number;
  host?: string;
}

export interface ApiServerHandle {
  url: string;
  port: number;
  close: () => Promise<void>;
}

function isSafeSegment(value: string): boolean {
  return value.length > 0 && value !== "." && value !== ".." && !/[\\/\0]/.test(value);
}

function decodeSegment(value: string): string | null {
  try {
    const decoded = decodeURIComponent(value);
    return isSafeSegment(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

function setCors(req: IncomingMessage, res: ServerResponse): void {
  const origin = req.headers.origin;
  res.setHeader("Access-Control-Allow-Origin", origin || "*");
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Allow-Private-Network", "true");
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(payload));
}

async function readBody(req: IncomingMessage, maxBytes = 5 * 1024 * 1024): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    total += buffer.length;
    if (total > maxBytes) throw new Error("Request body is too large.");
    chunks.push(buffer);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : {};
}

const MAX_EVIDENCE_BYTES = 100 * 1024 * 1024;
const SHORT_LINK_ID_PATTERN = /^[A-Za-z0-9_-]{6,64}$/;

function evidenceRunPath(release: string, guideId: string, runId: string): string {
  return `evidence/${release}/${guideId}/${runId}.json`;
}

function shortLinkDirectory(cwd: string): string {
  return path.resolve(cwd, ".4lothru", "short-links");
}

function shortLinkFile(cwd: string, id: string): string | null {
  if (!SHORT_LINK_ID_PATTERN.test(id)) return null;
  const root = shortLinkDirectory(cwd);
  const file = path.resolve(root, `${id}.json`);
  const relative = path.relative(root, file);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return null;
  return file;
}

function parseEvidenceList(raw: unknown): EvidenceRun[] | null {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { runs?: unknown }).runs)
      ? (raw as { runs: unknown[] }).runs
      : raw && typeof raw === "object" && "id" in raw
        ? [raw]
        : null;
  if (!list || list.length === 0) return null;
  const runs: EvidenceRun[] = [];
  for (const candidate of list) {
    const parsed = EvidenceRunSchema.safeParse(candidate);
    if (!parsed.success) return null;
    runs.push(parsed.data);
  }
  return runs;
}

interface ShortLinkRecord {
  id: string;
  createdAt: string;
  runs: EvidenceRun[];
}

function readShortLink(file: string): ShortLinkRecord | null {
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<ShortLinkRecord> | null;
    if (!raw || typeof raw !== "object" || typeof raw.id !== "string" || !Array.isArray(raw.runs)) return null;
    const runs: EvidenceRun[] = [];
    for (const candidate of raw.runs) {
      const parsed = EvidenceRunSchema.safeParse(candidate);
      if (!parsed.success) return null;
      runs.push(parsed.data);
    }
    return {
      id: raw.id,
      createdAt: typeof raw.createdAt === "string" ? raw.createdAt : new Date(0).toISOString(),
      runs,
    };
  } catch {
    return null;
  }
}

function evidenceFile(cwd: string, release: string, guideId: string, runId: string): string | null {
  if (!isSafeSegment(release) || !isSafeSegment(guideId) || !isSafeSegment(runId)) return null;
  const root = path.resolve(cwd, "evidence");
  const file = path.resolve(root, release, guideId, `${runId}.json`);
  const relative = path.relative(root, file);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return null;
  return file;
}

function readEvidenceRun(file: string): EvidenceRun | null {
  try {
    const parsed = EvidenceRunSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function sortEvidenceRuns(runs: EvidenceRun[]): EvidenceRun[] {
  return runs.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

function listEvidenceFiles(directory: string): string[] {
  if (!existsSync(directory)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...listEvidenceFiles(fullPath));
    else if (entry.isFile() && entry.name.endsWith(".json") && entry.name !== "index.json") files.push(fullPath);
  }
  return files;
}

export async function startApiServer(options: ApiServerOptions = {}): Promise<ApiServerHandle> {
  const cwd = path.resolve(options.cwd ?? process.cwd());
  const guidesRoot = path.join(cwd, "guides", "releases");
  const evidenceRoot = path.join(cwd, "evidence");
  const port = options.port ?? 4317;
  const host = options.host ?? "127.0.0.1";

  const server = createServer(async (req, res) => {
    setCors(req, res);
    const method = (req.method ?? "GET").toUpperCase();
    if (method === "OPTIONS") {
      res.statusCode = 204;
      res.end();
      return;
    }

    const pathname = new URL(req.url ?? "/", "http://localhost").pathname;

    try {
      if (method === "GET" && pathname === "/__4lothru/health") {
        sendJson(res, 200, {
          ok: true,
          guidesRoot: path.relative(cwd, guidesRoot) || "guides/releases",
          evidenceRoot: path.relative(cwd, evidenceRoot) || "evidence",
          shortLinks: true,
        });
        return;
      }

      if (method === "POST" && pathname === "/__4lothru/short-links") {
        const body = await readBody(req, MAX_EVIDENCE_BYTES);
        const runs = parseEvidenceList(body);
        if (!runs) {
          sendJson(res, 400, { error: "No valid evidence runs were provided." });
          return;
        }
        const directory = shortLinkDirectory(cwd);
        mkdirSync(directory, { recursive: true });
        let id = randomBytes(6).toString("base64url");
        let file = shortLinkFile(cwd, id);
        while (!file || existsSync(file)) {
          id = randomBytes(6).toString("base64url");
          file = shortLinkFile(cwd, id);
        }
        const record: ShortLinkRecord = { id, createdAt: new Date().toISOString(), runs };
        writeFileSync(file, `${JSON.stringify(record)}\n`);
        sendJson(res, 201, {
          id,
          url: `/s/${id}`,
          apiUrl: `/__4lothru/short-links/${id}`,
          path: `.4lothru/short-links/${id}.json`,
          createdAt: record.createdAt,
        });
        return;
      }

      const shortLinkMatch =
        method === "GET" || method === "DELETE"
          ? /^\/__4lothru\/short-links\/([^/]+)$/.exec(pathname)
          : null;
      if (shortLinkMatch) {
        const id = decodeSegment(shortLinkMatch[1] ?? "");
        const file = id ? shortLinkFile(cwd, id) : null;
        if (!file || !existsSync(file)) {
          sendJson(res, 404, { error: "Short link not found." });
          return;
        }
        if (method === "DELETE") {
          unlinkSync(file);
          sendJson(res, 200, { deleted: true, id });
          return;
        }
        const record = readShortLink(file);
        if (!record) {
          sendJson(res, 422, { error: "Short link file is invalid." });
          return;
        }
        sendJson(res, 200, record);
        return;
      }

      if (method === "POST" && pathname === "/__4lothru/releases") {
        const body = (await readBody(req)) as { release?: unknown } | null;
        const release = typeof body?.release === "string" ? body.release.trim() : "";
        if (!isSafeSegment(release)) {
          sendJson(res, 400, { error: "Release names must be simple path segments without slashes." });
          return;
        }
        const directory = path.join(guidesRoot, release);
        const existed = existsSync(directory);
        mkdirSync(directory, { recursive: true });
        sendJson(res, existed ? 200 : 201, { release, path: `guides/releases/${release}` });
        return;
      }

      const releaseRenameMatch =
        method === "PUT" || method === "PATCH"
          ? /^\/__4lothru\/releases\/([^/]+)$/.exec(pathname)
          : null;
      if (releaseRenameMatch) {
        const oldRelease = decodeSegment(releaseRenameMatch[1] ?? "");
        const body = (await readBody(req)) as { release?: unknown } | null;
        const nextRelease = typeof body?.release === "string" ? body.release.trim() : "";
        if (!oldRelease || !isSafeSegment(nextRelease)) {
          sendJson(res, 400, { error: "Invalid release name." });
          return;
        }
        const oldDir = path.join(guidesRoot, oldRelease);
        const newDir = path.join(guidesRoot, nextRelease);
        if (!existsSync(oldDir)) {
          sendJson(res, 404, { error: "Release not found." });
          return;
        }
        if (oldRelease !== nextRelease) {
          if (existsSync(newDir)) {
            sendJson(res, 409, { error: `Release ${nextRelease} already exists.` });
            return;
          }
          renameSync(oldDir, newDir);
          for (const file of readdirSync(newDir)) {
            if (!file.endsWith(".yaml") && !file.endsWith(".yml")) continue;
            const filePath = path.join(newDir, file);
            const text = readFileSync(filePath, "utf8");
            const updated = text.replace(/^(\s*release\s*:\s*)(?:"[^"]*"|'[^']*'|\S+)/m, `$1${nextRelease}`);
            writeFileSync(filePath, updated);
          }
        }
        sendJson(res, 200, { release: nextRelease });
        return;
      }

      const releaseDeleteMatch =
        method === "DELETE" ? /^\/__4lothru\/releases\/([^/]+)$/.exec(pathname) : null;
      if (releaseDeleteMatch) {
        const release = decodeSegment(releaseDeleteMatch[1] ?? "");
        if (!release) {
          sendJson(res, 400, { error: "Invalid release name." });
          return;
        }
        const directory = path.join(guidesRoot, release);
        if (!existsSync(directory)) {
          sendJson(res, 404, { error: "Release not found." });
          return;
        }
        rmSync(directory, { recursive: true, force: true });
        sendJson(res, 200, { deleted: true, release });
        return;
      }

      if (method === "PUT" || method === "POST") {
        if (pathname === "/__4lothru/guides") {
          const body = (await readBody(req)) as {
            release?: unknown;
            id?: unknown;
            guideId?: unknown;
            yaml?: unknown;
          } | null;
          const release = typeof body?.release === "string" ? body.release.trim() : "";
          const guideId =
            typeof body?.id === "string"
              ? body.id.trim()
              : typeof body?.guideId === "string"
                ? body.guideId.trim()
                : "";
          const yaml = typeof body?.yaml === "string" ? body.yaml : "";
          if (!isSafeSegment(release) || !isSafeSegment(guideId)) {
            sendJson(res, 400, { error: "Invalid release or guide id." });
            return;
          }
          const parsed = parseGuideYaml(yaml);
          if (!parsed.success) {
            sendJson(res, 422, {
              error: "Invalid guide YAML.",
              issues: parsed.issues as GuideValidationIssue[],
            });
            return;
          }
          const directory = path.join(guidesRoot, release);
          mkdirSync(directory, { recursive: true });
          const file = path.join(directory, `${guideId}.yaml`);
          writeFileSync(file, yaml);
          sendJson(res, 200, {
            path: `guides/releases/${release}/${guideId}.yaml`,
            release,
            guideId,
          });
          return;
        }
      }

      const evidenceGetMatch =
        method === "GET" ? /^\/__4lothru\/evidence(?:\/([^/]+)(?:\/([^/]+)(?:\/([^/]+))?)?)?$/.exec(pathname) : null;
      if (evidenceGetMatch) {
        const release = evidenceGetMatch[1] ? decodeSegment(evidenceGetMatch[1]) : null;
        const guideId = evidenceGetMatch[2] ? decodeSegment(evidenceGetMatch[2]) : null;
        const runId = evidenceGetMatch[3] ? decodeSegment(evidenceGetMatch[3]) : null;
        if ((evidenceGetMatch[1] && !release) || (evidenceGetMatch[2] && !guideId) || (evidenceGetMatch[3] && !runId)) {
          sendJson(res, 400, { error: "Invalid evidence path." });
          return;
        }
        if (runId && release && guideId) {
          const file = evidenceFile(cwd, release, guideId, runId);
          if (!file || !existsSync(file)) {
            sendJson(res, 404, { error: "Evidence run not found." });
            return;
          }
          const run = readEvidenceRun(file);
          if (!run) {
            sendJson(res, 422, { error: "Invalid evidence file." });
            return;
          }
          sendJson(res, 200, run);
          return;
        }
        const root = path.resolve(cwd, "evidence");
        const directory =
          release && guideId
            ? path.resolve(root, release, guideId)
            : release
              ? path.resolve(root, release)
              : root;
        const relative = path.relative(root, directory);
        if (relative.startsWith("..") || path.isAbsolute(relative)) {
          sendJson(res, 400, { error: "Invalid evidence path." });
          return;
        }
        const runs = sortEvidenceRuns(
          listEvidenceFiles(directory)
            .map(readEvidenceRun)
            .filter((run): run is EvidenceRun => run !== null),
        );
        sendJson(res, 200, { runs });
        return;
      }

      if (
        (method === "PUT" || method === "POST") &&
        (pathname === "/__4lothru/evidence" || pathname === "/__4lothru/shared-evidence")
      ) {
        const body = (await readBody(req, MAX_EVIDENCE_BYTES)) as { run?: unknown } | null;
        const candidate =
          body && typeof body === "object" && "run" in body ? body.run : body;
        const parsed = EvidenceRunSchema.safeParse(candidate);
        if (!parsed.success) {
          sendJson(res, 400, { error: "Invalid evidence run.", issues: parsed.error.issues });
          return;
        }
        const run = parsed.data;
        const file = evidenceFile(cwd, run.release, run.guideId, run.id);
        if (!file) {
          sendJson(res, 400, { error: "Evidence contains an invalid release, guide id, or run id." });
          return;
        }
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, `${JSON.stringify(run, null, 2)}\n`);
        sendJson(res, 200, {
          id: run.id,
          release: run.release,
          guideId: run.guideId,
          path: evidenceRunPath(run.release, run.guideId, run.id),
          url: `/shared-evidence/${encodeURIComponent(run.release)}/${encodeURIComponent(run.guideId)}/${encodeURIComponent(run.id)}`,
        });
        return;
      }

      const evidenceDeleteMatch =
        method === "DELETE" ? /^\/__4lothru\/evidence\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(pathname) : null;
      if (evidenceDeleteMatch) {
        const release = decodeSegment(evidenceDeleteMatch[1] ?? "");
        const guideId = decodeSegment(evidenceDeleteMatch[2] ?? "");
        const runId = decodeSegment(evidenceDeleteMatch[3] ?? "");
        const file = release && guideId && runId ? evidenceFile(cwd, release, guideId, runId) : null;
        if (!file || !existsSync(file)) {
          sendJson(res, 404, { error: "Evidence run not found." });
          return;
        }
        unlinkSync(file);
        sendJson(res, 200, { deleted: true, release, guideId, runId });
        return;
      }

      const guideDeleteMatch =
        method === "DELETE" ? /^\/__4lothru\/guides\/([^/]+)\/([^/]+)$/.exec(pathname) : null;
      if (guideDeleteMatch) {
        const release = decodeSegment(guideDeleteMatch[1] ?? "");
        const guideId = decodeSegment(guideDeleteMatch[2] ?? "");
        if (!release || !guideId) {
          sendJson(res, 400, { error: "Invalid release or guide id." });
          return;
        }
        const directory = path.join(guidesRoot, release);
        let deleted = false;
        for (const ext of ["yaml", "yml"]) {
          const file = path.join(directory, `${guideId}.${ext}`);
          if (existsSync(file)) {
            unlinkSync(file);
            deleted = true;
          }
        }
        if (!deleted) {
          sendJson(res, 404, { error: "Guide not found." });
          return;
        }
        sendJson(res, 200, { deleted: true, release, guideId });
        return;
      }

      sendJson(res, 404, { error: "Not found." });
    } catch (error) {
      sendJson(res, 500, {
        error: error instanceof Error ? error.message : "Unexpected API error.",
      });
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve());
  });
  const address = server.address();
  const actualPort = typeof address === "object" && address ? address.port : port;
  const url = `http://${host}:${actualPort}`;

  return {
    url,
    port: actualPort,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      }),
  };
}

export async function runApi(options: ApiServerOptions = {}): Promise<void> {
  const handle = await startApiServer(options);
  console.log(`4lothru local file and short-link API listening on ${handle.url}`);
  console.log("Keep this running while using the built-in /4lothru viewer to save guides and share evidence links.");
}
