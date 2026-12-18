import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  parseGuideJson,
  parseGuideYaml,
  stringifyGuideYaml,
  type Guide,
} from "@4lothru/guide-schema";

export interface ImportGuideOptions {
  /** Path to a recorded YAML/JSON guide file. */
  file: string;
  cwd?: string;
  /** Defaults to `<cwd>/guides/releases`. */
  guidesRoot?: string;
  force?: boolean;
}

export interface ImportedGuide {
  guide: Guide;
  filePath: string;
}

/**
 * Imports a recorded/shared YAML or JSON guide into `guides/releases/<release>/<id>.yaml`.
 * This is how a guide recorded in one browser can be recreated by someone else
 * from a single file — no manual authoring required.
 */
export function importGuideFile(options: ImportGuideOptions): ImportedGuide {
  const cwd = options.cwd ?? process.cwd();
  const sourcePath = path.resolve(cwd, options.file);
  if (!existsSync(sourcePath)) throw new Error(`Guide file not found: ${sourcePath}`);

  const text = readFileSync(sourcePath, "utf-8");
  const result = /\.json$/i.test(sourcePath) ? parseGuideJson(text) : parseGuideYaml(text);
  if (!result.success) {
    const details = result.issues.map((issue) => `  ${issue.path}: ${issue.message}`).join("\n");
    throw new Error(`Invalid guide file ${options.file}:\n${details}`);
  }

  const guide = result.guide;
  if (!isSafeSegment(guide.release) || !isSafeSegment(guide.id)) {
    throw new Error("Guide release and id must be simple path segments (no slashes or '..').");
  }

  const guidesRoot = options.guidesRoot ?? path.join(cwd, "guides", "releases");
  const releaseDir = path.join(guidesRoot, guide.release);
  const targetFile = path.join(releaseDir, `${guide.id}.yaml`);
  if (existsSync(targetFile) && !options.force) {
    throw new Error(`${targetFile} already exists. Re-run with --force to overwrite it.`);
  }

  mkdirSync(guidesRoot, { recursive: true });
  const stagingDir = mkdtempSync(path.join(guidesRoot, ".import-"));
  try {
    mkdirSync(path.join(stagingDir, guide.release), { recursive: true });
    writeFileSync(path.join(stagingDir, guide.release, `${guide.id}.yaml`), stringifyGuideYaml(guide));
    mkdirSync(releaseDir, { recursive: true });
    renameSync(path.join(stagingDir, guide.release, `${guide.id}.yaml`), targetFile);
  } finally {
    rmSync(stagingDir, { recursive: true, force: true });
  }

  return { guide, filePath: targetFile };
}

function isSafeSegment(value: string): boolean {
  return value.length > 0 && value !== "." && value !== ".." && !/[\\/]/.test(value);
}

export function runImport(options: ImportGuideOptions): void {
  try {
    const imported = importGuideFile(options);
    console.log(`✓ imported ${imported.guide.id} (${imported.guide.steps.length} steps) → ${imported.filePath}`);
    console.log(`Run \`4lothru validate\` and \`4lothru build\` to publish it to the viewer.`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
