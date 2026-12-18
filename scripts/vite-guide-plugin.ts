import type { Plugin } from "vite";
import { existsSync, readFileSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseAuthorGuideYaml, resolveGuide, type AuthorGuide, type GuideCatalogEntry } from "@4lothru/guide-schema";

const here = path.dirname(fileURLToPath(import.meta.url));
const GUIDES_ROOT = path.resolve(here, "../guides/releases");
const SDK_GLOBAL_BUNDLE = path.resolve(here, "../packages/sdk/dist/index.global.js");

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

/**
 * Dev-only Vite middleware that serves `guides/releases/<release>/<id>.yaml`
 * (or `.yml`) as validated JSON, so `pnpm dev` works without a separate
 * `4lothru build` step. The real static JSON assets are produced by the CLI for
 * deployment.
 */
export function guideDevServerPlugin(guidesRoot: string = GUIDES_ROOT): Plugin {
  return {
    name: "trail-dev-server",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.url?.match(/^\/guides\/index\.json(?:\?.*)?$/)) {
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(await loadCatalog(guidesRoot)));
          return;
        }

        const match = req.url?.match(/^\/guides\/releases\/([^/]+)\/([^/]+)\.json(?:\?.*)?$/);
        if (!match) {
          next();
          return;
        }

        const [, release, guideId] = match as [string, string, string];
        const releasePath = path.join(guidesRoot, release);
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
          res.statusCode = 404;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: "Guide not found" }));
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
          res.statusCode = 422;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: "Invalid guide", issues: result.issues }));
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
