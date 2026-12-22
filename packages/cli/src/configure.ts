import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import {
  instrumentAngularViewerRoute,
  instrumentFrameworkEntry,
  type InstrumentedFile,
  type InstrumentResult,
} from "./instrument.js";

export interface GuideSyncResult {
  targetRoot: string | null;
  files: string[];
}

export interface ProjectConfiguration {
  instrumentation: InstrumentResult;
  angularRoutes: InstrumentedFile[];
  guides: GuideSyncResult;
  devServer: DevServerScriptResult | null;
  clearedCaches: string[];
}

export interface DevServerScriptResult {
  packageJson: string;
  script: string;
  command: string;
  changed: boolean;
}

export interface GuideSyncOptions {
  projectRoot?: string;
  outputRoot?: string;
  targetRoot?: string;
  removeWhenMissing?: boolean;
}

function isWorkspace(cwd: string): boolean {
  return (
    existsSync(path.join(cwd, "pnpm-workspace.yaml")) &&
    existsSync(path.join(cwd, "packages", "4lothru", "package.json"))
  );
}

function listFiles(directory: string): string[] {
  const files: string[] = [];
  const walk = (current: string): void => {
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else files.push(full);
    }
  };
  if (existsSync(directory)) walk(directory);
  return files;
}

/**
 * Copies `4lothru build` output (dist/index.json and dist/releases) into the
 * application's served static directory, defaulting to public/guides.
 */
export function syncGuidesToPublic(options: GuideSyncOptions = {}): GuideSyncResult {
  const projectRoot = path.resolve(options.projectRoot ?? process.cwd());
  if (isWorkspace(projectRoot)) return { targetRoot: null, files: [] };

  const outputRoot = path.resolve(options.outputRoot ?? path.join(projectRoot, "dist", "releases"));
  const catalogFile = path.join(path.dirname(outputRoot), "index.json");
  const targetRoot = path.resolve(options.targetRoot ?? path.join(projectRoot, "public", "guides"));
  const hasCatalog = existsSync(catalogFile);
  const hasReleases = existsSync(outputRoot);

  if (!hasCatalog && !hasReleases) {
    if (options.removeWhenMissing) {
      rmSync(path.join(targetRoot, "index.json"), { force: true });
      rmSync(path.join(targetRoot, "releases"), { recursive: true, force: true });
    }
    return { targetRoot: null, files: [] };
  }

  mkdirSync(targetRoot, { recursive: true });
  if (hasCatalog) {
    copyFileSync(catalogFile, path.join(targetRoot, "index.json"));
  } else if (options.removeWhenMissing) {
    rmSync(path.join(targetRoot, "index.json"), { force: true });
  }

  const targetReleases = path.join(targetRoot, "releases");
  if (hasReleases) {
    rmSync(targetReleases, { recursive: true, force: true });
    cpSync(outputRoot, targetReleases, { recursive: true });
  } else if (options.removeWhenMissing) {
    rmSync(targetReleases, { recursive: true, force: true });
  }

  return { targetRoot, files: listFiles(targetRoot) };
}

/** Publishes any previously built guides already present under dist/. */
export function syncExistingGuidesToPublic(cwd = process.cwd()): GuideSyncResult {
  const catalogFile = path.join(cwd, "dist", "index.json");
  const releasesRoot = path.join(cwd, "dist", "releases");
  if (!existsSync(catalogFile) && !existsSync(releasesRoot)) {
    return { targetRoot: null, files: [] };
  }
  return syncGuidesToPublic({
    projectRoot: cwd,
    outputRoot: releasesRoot,
  });
}

/**
 * Removes Vite/Angular dev-server dependency prebundles. If a dev server was
 * running during an install or upgrade, these caches can keep serving the old
 * copy of 4lothru even though node_modules already contains the new version.
 */
export function clearStaleDevServerCaches(cwd = process.cwd()): string[] {
  const removed: string[] = [];
  const remove = (target: string): void => {
    if (!existsSync(target)) return;
    rmSync(target, { recursive: true, force: true });
    removed.push(target);
  };

  remove(path.join(cwd, "node_modules", ".vite"));
  remove(path.join(cwd, "node_modules", ".vite-temp"));
  remove(path.join(cwd, "node_modules", ".cache", "vite"));

  const angularCache = path.join(cwd, ".angular", "cache");
  const walkAngularCache = (directory: string, depth: number): void => {
    if (depth > 6 || !existsSync(directory)) return;
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const full = path.join(directory, entry.name);
      if (entry.name === "vite" && path.basename(directory) === "dev-server") {
        remove(full);
        continue;
      }
      walkAngularCache(full, depth + 1);
    }
  };
  walkAngularCache(angularCache, 0);

  return removed;
}

export interface ViewerConfigSyncResult {
  target: string | null;
}

/**
 * Copies `4lothru.config.json` into the app's served public directory so the
 * built-in viewer can read the application name and base URL at runtime.
 */
export function syncViewerConfigToPublic(options: { projectRoot?: string } = {}): string | null {
  const projectRoot = path.resolve(options.projectRoot ?? process.cwd());
  if (isWorkspace(projectRoot)) return null;

  const source = path.join(projectRoot, "4lothru.config.json");
  if (!existsSync(source)) return null;

  const publicRoot = path.join(projectRoot, "public");
  mkdirSync(publicRoot, { recursive: true });
  const target = path.join(publicRoot, "4lothru.config.json");
  if (path.resolve(source) !== path.resolve(target)) {
    copyFileSync(source, target);
  }
  return target;
}

/**
 * Wraps the app's dev/start script so the local 4lothru short-link service
 * starts together with the dev server and is available to Trail.init().
 */
export function ensureDevServerScript(cwd = process.cwd()): DevServerScriptResult | null {
  if (isWorkspace(cwd)) return null;
  const packageJson = path.join(cwd, "package.json");
  if (!existsSync(packageJson)) return null;
  let pkg: Record<string, unknown>;
  try {
    const parsed = JSON.parse(readFileSync(packageJson, "utf8")) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    pkg = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  const scripts = (pkg.scripts && typeof pkg.scripts === "object" ? pkg.scripts : {}) as Record<string, unknown>;
  const script =
    typeof scripts.dev === "string" && scripts.dev.trim()
      ? "dev"
      : typeof scripts.start === "string" && scripts.start.trim()
        ? "start"
        : null;
  if (!script) return null;
  const original = String(scripts[script]);
  if (/\b4lothru\s+(?:dev|api)\b/.test(original)) {
    return { packageJson, script, command: original, changed: false };
  }
  const command = `4lothru dev -- ${original}`;
  scripts[script] = command;
  pkg.scripts = scripts;
  writeFileSync(packageJson, `${JSON.stringify(pkg, null, 2)}\n`);
  return { packageJson, script, command, changed: true };
}

export function configureProject(cwd = process.cwd()): ProjectConfiguration & {
  viewerConfig: ViewerConfigSyncResult;
} {
  const instrumentation = instrumentFrameworkEntry(cwd);
  const angularRoutes =
    instrumentation.framework === "angular" ? instrumentAngularViewerRoute(cwd) : [];
  const guides = syncExistingGuidesToPublic(cwd);
  const viewerConfig = { target: syncViewerConfigToPublic({ projectRoot: cwd }) };
  const devServer = ensureDevServerScript(cwd);
  const clearedCaches = clearStaleDevServerCaches(cwd);

  return {
    instrumentation,
    angularRoutes,
    guides,
    viewerConfig,
    devServer,
    clearedCaches,
  };
}
