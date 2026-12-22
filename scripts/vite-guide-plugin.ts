import type { Plugin } from "vite";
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
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  EvidenceRunSchema,
  parseAuthorGuideYaml,
  resolveGuide,
  type AuthorGuide,
  type EvidenceRun,
  type GuideCatalogEntry,
} from "@4lothru/guide-schema";

const here = path.dirname(fileURLToPath(import.meta.url));
const GUIDES_ROOT = path.resolve(here, "../guides/releases");
const SDK_GLOBAL_BUNDLE = path.resolve(here, "../packages/sdk/dist/index.global.js");
const SHARED_EVIDENCE_ROOT = path.resolve(here, "../evidence");
const MAX_SHARED_EVIDENCE_BYTES = 100 * 1024 * 1024;

async function loadCatalog(guidesRoot: string): Promise<GuideCatalogEntry[]> {
  if (!existsSync(guidesRoot)) return [];
  const entries: GuideCatalogEntry[] = [];

  for (const release of (await readdir(guidesRoot, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()) {
    const releasePath = path.join(guidesRoot, release);
    const files = (await readdir(releasePath)).filter((file) => file.endsWith(".yaml") || file.endsWith(".yml"));
    const parsedGuides = await Promise.all(
      files.map(async (file) => parseAuthorGuideYaml(await readFile(path.join(releasePath, file), "utf-8"))),
    );
    const authorGuides = new Map<string, AuthorGuide>();
    for (const result of parsedGuides) {
      if (result.success) authorGuides.set(result.guide.id, result.guide);
    }
    for (const result of parsedGuides) {
      if (!result.success) continue;
      const resolved = resolveGuide(result.guide, authorGuides);
      if (!resolved.success) continue;
      entries.push({
        id: resolved.guide.id,
        title: resolved.guide.title,
        application: resolved.guide.application,
        release,
        stepCount: resolved.guide.steps.length,
        startUrl: resolved.guide.start.url,
        status: resolved.guide.status,
        ...(resolved.guide.supersededBy ? { supersededBy: resolved.guide.supersededBy } : {}),
        ...(resolved.guide.feature ? { feature: resolved.guide.feature } : {}),
        ...(resolved.guide.ticket ? { ticket: resolved.guide.ticket } : {}),
      });
    }
  }

  return entries.sort((a, b) => `${a.release}/${a.id}`.localeCompare(`${b.release}/${b.id}`));
}

function guideReleaseDirectory(root: string, release: string): string | null {
  if (!isSafePathSegment(release)) return null;
  return path.join(root, release);
}

function guideFilesForRelease(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory).filter((file) => file.endsWith(".yaml") || file.endsWith(".yml"));
}

function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.replace(/\s+#.*$/, "").trim();
  if (trimmed.startsWith('"')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (typeof parsed === "string") return parsed;
    } catch {
      // Fall through to a best-effort unquote.
    }
    return trimmed.slice(1, -1);
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

function formatYamlScalar(value: string): string {
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value) ? value : JSON.stringify(value);
}

/**
 * Rewrites a guide's release field (and supersededBy release references) in
 * YAML text while leaving the rest of the file untouched.
 */
function rewriteGuideReleaseYaml(
  yamlText: string,
  oldRelease: string,
  newRelease: string,
  forceTopLevel: boolean,
): { text: string; changed: boolean } {
  let changed = false;
  const lines = yamlText.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const match = /^(\s*)release\s*:\s*(.*)$/.exec(line);
    if (match) {
      const indent = match[1] ?? "";
      const valueText = match[2] ?? "";
      const isTopLevel = indent.length === 0;
      if ((isTopLevel && forceTopLevel) || unquoteYamlScalar(valueText) === oldRelease) {
        lines[index] = `${indent}release: ${formatYamlScalar(newRelease)}`;
        changed = true;
        continue;
      }
    }
    // Also handle inline maps such as `supersededBy: { release: 2026.08.26, id: X }`.
    const inline = line.replace(
      /(\brelease\s*:\s*)(?:"([^"]*)"|'([^']*)'|([^,}\s]+))/g,
      (full, prefix: string, doubleQuoted?: string, singleQuoted?: string, plain?: string) => {
        const value = doubleQuoted ?? singleQuoted ?? plain;
        if (value !== oldRelease) return full;
        changed = true;
        return `${prefix}${formatYamlScalar(newRelease)}`;
      },
    );
    if (inline !== line) lines[index] = inline;
  }
  return { text: lines.join("\n"), changed };
}

function renameReleaseFiles(
  guidesRoot: string,
  oldRelease: string,
  newRelease: string,
): { ok: true; renamed: number } | { ok: false; status: number; error: string } {
  const oldDirectory = guideReleaseDirectory(guidesRoot, oldRelease);
  const newDirectory = guideReleaseDirectory(guidesRoot, newRelease);
  if (!oldDirectory || !newDirectory) {
    return { ok: false, status: 400, error: "Release names must be simple path segments (no slashes or '..')." };
  }
  if (!existsSync(oldDirectory)) {
    return { ok: false, status: 404, error: "Release not found." };
  }
  if (oldRelease === newRelease) return { ok: true, renamed: 0 };
  if (existsSync(newDirectory)) {
    return { ok: false, status: 409, error: `Release ${newRelease} already exists.` };
  }

  const updates: Array<{ file: string; text: string }> = [];
  for (const file of guideFilesForRelease(oldDirectory)) {
    const filePath = path.join(oldDirectory, file);
    const original = readFileSync(filePath, "utf-8");
    const rewritten = rewriteGuideReleaseYaml(original, oldRelease, newRelease, true);
    if (!rewritten.changed) {
      return { ok: false, status: 422, error: `${oldRelease}/${file} has no release field to rename.` };
    }
    updates.push({ file, text: rewritten.text });
  }

  // Update supersededBy references to the renamed release in other releases too.
  const externalUpdates: Array<{ filePath: string; text: string }> = [];
  if (existsSync(guidesRoot)) {
    for (const entry of readdirSync(guidesRoot, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === oldRelease) continue;
      const directory = path.join(guidesRoot, entry.name);
      for (const file of guideFilesForRelease(directory)) {
        const filePath = path.join(directory, file);
        const original = readFileSync(filePath, "utf-8");
        const rewritten = rewriteGuideReleaseYaml(original, oldRelease, newRelease, false);
        if (rewritten.changed) externalUpdates.push({ filePath, text: rewritten.text });
      }
    }
  }

  renameSync(oldDirectory, newDirectory);
  for (const update of updates) {
    writeFileSync(path.join(newDirectory, update.file), update.text);
  }
  for (const update of externalUpdates) {
    writeFileSync(update.filePath, update.text);
  }
  return { ok: true, renamed: updates.length };
}

/**
 * Dev-only Vite middleware that serves `guides/releases/<release>/<id>.yaml`
 * (or `.yml`) as validated JSON, so `pnpm dev` works without a separate
 * `4lothru build` step. It also supports deleting a guide and renaming a
 * release in the local guides folder. The real static JSON assets are produced
 * by the CLI for deployment.
 */
export function guideDevServerPlugin(guidesRoot: string = GUIDES_ROOT): Plugin {
  return {
    name: "trail-dev-server",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const method = (req.method ?? "GET").toUpperCase();
        const url = req.url ?? "";
        const pathname = url.split("?")[0] ?? url;

        if (method === "GET" && pathname === "/4lothru.config.json") {
          const projectRoot = path.resolve(guidesRoot, "..", "..");
          const configFile = path.join(projectRoot, "4lothru.config.json");
          if (existsSync(configFile)) {
            res.statusCode = 200;
            res.setHeader("Content-Type", "application/json");
            res.setHeader("Cache-Control", "no-store");
            res.end(readFileSync(configFile, "utf8"));
            return;
          }
          next();
          return;
        }

        if (method === "GET" && pathname === "/guides/index.json") {
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json");
          res.setHeader("Cache-Control", "no-store");
          res.end(JSON.stringify(await loadCatalog(guidesRoot)));
          return;
        }

        if (method === "GET" && pathname === "/__4lothru/releases") {
          const releases = existsSync(guidesRoot)
            ? readdirSync(guidesRoot, { withFileTypes: true })
                .filter(
                  (entry) =>
                    entry.isDirectory() && isSafePathSegment(entry.name) && !entry.name.startsWith("."),
                )
                .map((entry) => entry.name)
                .sort((a, b) => b.localeCompare(a))
            : [];
          sendJson(res, 200, { releases });
          return;
        }

        if (
          method === "POST" &&
          (pathname === "/guides/releases" || pathname === "/__4lothru/releases")
        ) {
          if (typeof req[Symbol.asyncIterator] !== "function") {
            sendJson(res, 400, { error: "Release creation request body is missing." });
            return;
          }
          let body: unknown;
          try {
            body = await readJsonBody(req as AsyncIterable<unknown>);
          } catch (error) {
            sendJson(res, 400, {
              error: error instanceof Error ? error.message : "Could not read the request body.",
            });
            return;
          }
          const rawName =
            body && typeof body === "object"
              ? ((body as { release?: unknown; name?: unknown }).release ??
                (body as { name?: unknown }).name)
              : undefined;
          if (typeof rawName !== "string" || !rawName.trim()) {
            sendJson(res, 400, { error: "A release name is required." });
            return;
          }
          const release = rawName.trim();
          const directory = guideReleaseDirectory(guidesRoot, release);
          if (!directory) {
            sendJson(res, 400, { error: "Release names must be simple path segments (no slashes or '..')." });
            return;
          }
          if (existsSync(directory)) {
            sendJson(res, 409, { error: `Release ${release} already exists.` });
            return;
          }
          try {
            mkdirSync(directory, { recursive: true });
            sendJson(res, 201, { release });
          } catch (error) {
            sendJson(res, 500, {
              error: error instanceof Error ? error.message : "Could not create release.",
            });
          }
          return;
        }

        const releaseDeleteMatch =
          method === "DELETE"
            ? (/^\/guides\/releases\/([^/]+)\/?$/.exec(pathname) ??
              /^\/__4lothru\/releases\/([^/]+)$/.exec(pathname))
            : null;
        if (releaseDeleteMatch) {
          const release = decodePathSegment(releaseDeleteMatch[1] ?? "");
          const directory = release ? guideReleaseDirectory(guidesRoot, release) : null;
          if (!release || !directory) {
            sendJson(res, 400, { error: "Invalid release name." });
            return;
          }
          if (!existsSync(directory)) {
            sendJson(res, 404, { error: "Release not found." });
            return;
          }
          try {
            rmSync(directory, { recursive: true, force: true });
            sendJson(res, 200, { deleted: true, release });
          } catch (error) {
            sendJson(res, 500, {
              error: error instanceof Error ? error.message : "Could not delete release.",
            });
          }
          return;
        }

        const renameMatch =
          method === "POST"
            ? /^\/__4lothru\/releases\/([^/]+)\/rename$/.exec(pathname)
            : method === "PUT" || method === "PATCH"
              ? /^\/guides\/releases\/([^/]+)\/?$/.exec(pathname)
              : null;
        if (renameMatch) {
          const oldRelease = decodePathSegment(renameMatch[1] ?? "");
          if (!oldRelease) {
            sendJson(res, 400, { error: "Invalid release name." });
            return;
          }
          if (typeof req[Symbol.asyncIterator] !== "function") {
            sendJson(res, 400, { error: "Release rename request body is missing." });
            return;
          }
          let body: unknown;
          try {
            body = await readJsonBody(req as AsyncIterable<unknown>);
          } catch (error) {
            sendJson(res, 400, { error: error instanceof Error ? error.message : "Could not read the request body." });
            return;
          }
          const rawName =
            body && typeof body === "object"
              ? ((body as { release?: unknown; name?: unknown; newRelease?: unknown }).release ??
                (body as { name?: unknown }).name ??
                (body as { newRelease?: unknown }).newRelease)
              : undefined;
          if (typeof rawName !== "string" || !rawName.trim()) {
            sendJson(res, 400, { error: "A new release name is required." });
            return;
          }
          const newRelease = rawName.trim();
          const result = renameReleaseFiles(guidesRoot, oldRelease, newRelease);
          if (!result.ok) {
            sendJson(res, result.status, { error: result.error });
            return;
          }
          sendJson(res, 200, { release: newRelease, renamed: result.renamed });
          return;
        }

        const match = /^\/guides\/releases\/([^/]+)\/([^/]+)\.json(?:\?.*)?$/.exec(pathname);
        if (!match) {
          next();
          return;
        }

        const release = decodePathSegment(match[1] ?? "");
        const guideId = decodePathSegment(match[2] ?? "");
        if (!release || !guideId) {
          sendJson(res, 400, { error: "Invalid release or guide id." });
          return;
        }
        const releasePath = guideReleaseDirectory(guidesRoot, release)!;
        const origin = req.headers.origin;

        if (origin === "http://localhost:4200") {
          res.setHeader("Access-Control-Allow-Origin", origin);
        }

        const guideFiles = existsSync(releasePath) ? await readdir(releasePath) : [];
        const parsedGuides = await Promise.all(
          guideFiles
            .filter((file) => file.endsWith(".yaml") || file.endsWith(".yml"))
            .map(async (file) => ({
              file,
              result: parseAuthorGuideYaml(await readFile(path.join(releasePath, file), "utf-8")),
            })),
        );
        const requested = parsedGuides.find(
          (entry) =>
            entry.file === `${guideId}.yaml` ||
            entry.file === `${guideId}.yml` ||
            (entry.result.success && entry.result.guide.id === guideId),
        );

        if (!requested) {
          sendJson(res, 404, { error: "Guide not found" });
          return;
        }

        if (method === "DELETE") {
          try {
            unlinkSync(path.join(releasePath, requested.file));
            if (readdirSync(releasePath).length === 0) {
              rmSync(releasePath, { recursive: true, force: true });
            }
            sendJson(res, 200, { deleted: true, release, guideId });
          } catch (error) {
            sendJson(res, 500, {
              error: error instanceof Error ? error.message : "Could not delete guide.",
            });
          }
          return;
        }

        if (method !== "GET" && method !== "HEAD") {
          sendJson(res, 405, { error: "Method not allowed." });
          return;
        }

        const authorGuides = new Map<string, AuthorGuide>();
        for (const { result } of parsedGuides) {
          if (result.success) authorGuides.set(result.guide.id, result.guide);
        }
        const result = requested.result.success
          ? resolveGuide(requested.result.guide, authorGuides)
          : requested.result;

        if (!result.success) {
          sendJson(res, 422, { error: "Invalid guide", issues: result.issues });
          return;
        }

        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(result.guide));
      });
    },
  };
}

/**
 * Serves the SDK's browser global bundle at `/sdk.global.js` and includes it in
 * viewer builds. The record page uses it for the "inject the recorder into an
 * app that does not load 4lothru yet" bookmarklet/console fallback.
 */
export function sdkGlobalPlugin(): Plugin {
  return {
    name: "trail-sdk-global",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.match(/^\/sdk\.global\.js(?:\?.*)?$/)) {
          next();
          return;
        }
        if (!existsSync(SDK_GLOBAL_BUNDLE)) {
          res.statusCode = 404;
          res.setHeader("Content-Type", "application/javascript");
          res.end("// 4lothru SDK bundle has not been built yet.");
          return;
        }
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/javascript; charset=utf-8");
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.end(readFileSync(SDK_GLOBAL_BUNDLE));
      });
    },
    generateBundle() {
      if (!existsSync(SDK_GLOBAL_BUNDLE)) return;
      this.emitFile({
        type: "asset",
        fileName: "sdk.global.js",
        source: readFileSync(SDK_GLOBAL_BUNDLE),
      });
    },
  };
}

function isSafePathSegment(value: string): boolean {
  return value.length > 0 && value !== "." && value !== ".." && !/[\\/\0]/.test(value);
}

function decodePathSegment(value: string): string | null {
  try {
    const decoded = decodeURIComponent(value);
    return isSafePathSegment(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

function sharedEvidenceDirectory(root: string, release: string, guideId: string): string | null {
  if (!isSafePathSegment(release) || !isSafePathSegment(guideId)) return null;
  const absoluteRoot = path.resolve(root);
  const directory = path.resolve(absoluteRoot, release, guideId);
  const relative = path.relative(absoluteRoot, directory);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return null;
  return directory;
}

function sharedEvidenceFile(
  root: string,
  release: string,
  guideId: string,
  runId: string,
): string | null {
  if (!isSafePathSegment(runId)) return null;
  const directory = sharedEvidenceDirectory(root, release, guideId);
  if (!directory) return null;
  const file = path.resolve(directory, `${runId}.json`);
  const relative = path.relative(path.resolve(root), file);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return null;
  return file;
}

function sharedEvidenceRoute(evidence: Pick<EvidenceRun, "release" | "guideId" | "id">): string {
  return `/shared-evidence/${encodeURIComponent(evidence.release)}/${encodeURIComponent(evidence.guideId)}/${encodeURIComponent(evidence.id)}`;
}

function parseSharedEvidenceItemPath(
  root: string,
  pathname: string,
): { release: string; guideId: string; runId: string; file: string } | null {
  const match = /^\/shared-evidence\/([^/]+)\/([^/]+)\/([^/]+)\.json$/.exec(pathname);
  if (!match) return null;
  const release = decodePathSegment(match[1] ?? "");
  const guideId = decodePathSegment(match[2] ?? "");
  const runId = decodePathSegment(match[3] ?? "");
  if (!release || !guideId || !runId) return null;
  const file = sharedEvidenceFile(root, release, guideId, runId);
  return file ? { release, guideId, runId, file } : null;
}

function sendJson(res: { statusCode: number; setHeader(name: string, value: string): void; end(body: string): void }, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: AsyncIterable<unknown>): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk)
      ? chunk
      : typeof chunk === "string"
        ? Buffer.from(chunk)
        : Buffer.from(chunk as Uint8Array);
    total += buffer.length;
    if (total > MAX_SHARED_EVIDENCE_BYTES) throw new Error("The evidence payload is too large.");
    chunks.push(buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

function listSharedEvidenceFiles(root: string): string[] {
  if (!existsSync(root)) return [];
  const results: string[] = [];
  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(fullPath);
      else if (entry.isFile() && entry.name.endsWith(".json") && entry.name !== "index.json") results.push(fullPath);
    }
  };
  visit(root);
  return results;
}

function readSharedRun(file: string): EvidenceRun | null {
  try {
    const parsed = EvidenceRunSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function sortSharedRuns(runs: EvidenceRun[]): EvidenceRun[] {
  return runs.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

function listSharedRuns(files: string[]): EvidenceRun[] {
  return sortSharedRuns(
    files
      .map(readSharedRun)
      .filter((run): run is EvidenceRun => run !== null),
  );
}

function sharedEvidenceMiddleware(root: string) {
  return async (
    req: {
      url?: string;
      method?: string;
      [Symbol.asyncIterator]?: () => AsyncIterator<unknown>;
    },
    res: { statusCode: number; setHeader(name: string, value: string): void; end(body: string): void },
    next: () => void,
  ): Promise<void> => {
    const url = req.url ?? "";
    const pathname = url.split("?")[0] ?? url;

    if (req.method === "POST" && pathname === "/__4lothru/shared-evidence") {
      if (typeof req[Symbol.asyncIterator] !== "function") {
        sendJson(res, 400, { error: "Evidence request body is missing." });
        return;
      }
      try {
        const parsed = await readJsonBody(req as AsyncIterable<unknown>);
        const list = Array.isArray(parsed)
          ? parsed
          : parsed && typeof parsed === "object" && Array.isArray((parsed as { runs?: unknown }).runs)
            ? (parsed as { runs: unknown[] }).runs
            : parsed && typeof parsed === "object" && "id" in parsed
              ? [parsed]
              : null;
        if (!list || list.length === 0) {
          sendJson(res, 400, { error: "No evidence runs were provided." });
          return;
        }

        const runs: EvidenceRun[] = [];
        for (const candidate of list) {
          const result = EvidenceRunSchema.safeParse(candidate);
          if (!result.success) {
            sendJson(res, 400, { error: "Invalid evidence run.", issues: result.error.issues });
            return;
          }
          const file = sharedEvidenceFile(
            root,
            result.data.release,
            result.data.guideId,
            result.data.id,
          );
          if (!file) {
            sendJson(res, 400, { error: "Evidence contains an invalid release, guide id, or run id." });
            return;
          }
          runs.push(result.data);
        }

        const written = runs.map((run) => {
          const file = sharedEvidenceFile(root, run.release, run.guideId, run.id)!;
          mkdirSync(path.dirname(file), { recursive: true });
          writeFileSync(file, `${JSON.stringify(run, null, 2)}\n`);
          return {
            id: run.id,
            release: run.release,
            guideId: run.guideId,
            file: path.relative(path.resolve(root), file).split(path.sep).join("/"),
            url: sharedEvidenceRoute(run),
          };
        });
        sendJson(res, 200, { runs: written });
      } catch (error) {
        sendJson(res, 400, {
          error: error instanceof Error ? error.message : "Could not save shared evidence.",
        });
      }
      return;
    }

    if (req.method === "PUT" || req.method === "DELETE") {
      if (!pathname.startsWith("/shared-evidence/")) {
        next();
        return;
      }
      const item = parseSharedEvidenceItemPath(root, pathname);
      if (!item) {
        sendJson(res, 404, { error: "Shared evidence not found." });
        return;
      }

      if (req.method === "DELETE") {
        if (!existsSync(item.file)) {
          sendJson(res, 200, { deleted: false });
          return;
        }
        try {
          unlinkSync(item.file);
          sendJson(res, 200, { deleted: true });
        } catch {
          sendJson(res, 500, { error: "Could not delete shared evidence." });
        }
        return;
      }

      if (typeof req[Symbol.asyncIterator] !== "function") {
        sendJson(res, 400, { error: "Evidence request body is missing." });
        return;
      }
      if (!existsSync(item.file)) {
        sendJson(res, 404, { error: "Shared evidence not found." });
        return;
      }
      try {
        const parsed = await readJsonBody(req as AsyncIterable<unknown>);
        const result = EvidenceRunSchema.safeParse(parsed);
        if (!result.success) {
          sendJson(res, 400, { error: "Invalid evidence run.", issues: result.error.issues });
          return;
        }
        if (
          result.data.release !== item.release ||
          result.data.guideId !== item.guideId ||
          result.data.id !== item.runId
        ) {
          sendJson(res, 400, { error: "Evidence identity does not match the URL." });
          return;
        }
        writeFileSync(item.file, `${JSON.stringify(result.data, null, 2)}\n`);
        sendJson(res, 200, { run: result.data, url: sharedEvidenceRoute(result.data) });
      } catch (error) {
        sendJson(res, 400, {
          error: error instanceof Error ? error.message : "Could not update shared evidence.",
        });
      }
      return;
    }

    if (req.method === "GET" && pathname === "/shared-evidence/index.json") {
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Cache-Control", "no-store");
      res.end(JSON.stringify({ runs: listSharedRuns(listSharedEvidenceFiles(root)) }));
      return;
    }

    if (req.method === "GET" && pathname.startsWith("/shared-evidence/")) {
      const collectionMatch = /^\/shared-evidence\/([^/]+)\/([^/]+)\/index\.json$/.exec(pathname);
      if (collectionMatch) {
        const release = decodePathSegment(collectionMatch[1] ?? "");
        const guideId = decodePathSegment(collectionMatch[2] ?? "");
        const directory =
          release && guideId ? sharedEvidenceDirectory(root, release, guideId) : null;
        if (!directory) {
          sendJson(res, 404, { error: "Shared evidence not found." });
          return;
        }
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");
        res.end(JSON.stringify({ runs: listSharedRuns(listSharedEvidenceFiles(directory)) }));
        return;
      }

      const item = parseSharedEvidenceItemPath(root, pathname);
      if (!item) {
        if (/^\/shared-evidence\/[^/]+\/[^/]+\/[^/]+\.json$/.test(pathname)) {
          sendJson(res, 404, { error: "Shared evidence not found." });
          return;
        }
        next();
        return;
      }
      if (!existsSync(item.file)) {
        sendJson(res, 404, { error: "Shared evidence not found." });
        return;
      }
      try {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");
        res.end(readFileSync(item.file, "utf8"));
      } catch {
        sendJson(res, 404, { error: "Shared evidence not found." });
      }
      return;
    }

    next();
  };
}

/**
 * Serves locally shared evidence files under `/shared-evidence/...` and accepts
 * POSTs from the viewer to persist runs into a folder on disk. No external
 * backend is involved: the viewer's own dev/preview server reads and writes the
 * files, so a link works for anyone who can reach that server (or a static
 * deployment that includes the exported `shared-evidence/` assets).
 */
export function sharedEvidencePlugin(sharedRoot?: string): Plugin {
  const root = sharedRoot ? path.resolve(sharedRoot) : SHARED_EVIDENCE_ROOT;
  const middleware = sharedEvidenceMiddleware(root);
  return {
    name: "trail-shared-evidence",
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
    generateBundle() {
      const files = listSharedEvidenceFiles(root);
      if (files.length === 0) return;
      const allRuns = listSharedRuns(files);
      const byDirectory = new Map<string, EvidenceRun[]>();

      for (const file of files) {
        const relative = path.relative(root, file).split(path.sep).join("/");
        this.emitFile({
          type: "asset",
          fileName: `shared-evidence/${relative}`,
          source: readFileSync(file),
        });
        const run = readSharedRun(file);
        if (!run) continue;
        const relativeDirectory = path
          .relative(root, path.dirname(file))
          .split(path.sep)
          .join("/");
        if (!relativeDirectory || relativeDirectory === "." || relativeDirectory.startsWith("..")) continue;
        const entries = byDirectory.get(relativeDirectory) ?? [];
        entries.push(run);
        byDirectory.set(relativeDirectory, entries);
      }

      this.emitFile({
        type: "asset",
        fileName: "shared-evidence/index.json",
        source: `${JSON.stringify({ runs: allRuns }, null, 2)}\n`,
      });
      for (const [directory, runs] of byDirectory) {
        this.emitFile({
          type: "asset",
          fileName: `shared-evidence/${directory}/index.json`,
          source: `${JSON.stringify({ runs: sortSharedRuns(runs) }, null, 2)}\n`,
        });
      }
    },
  };
}
