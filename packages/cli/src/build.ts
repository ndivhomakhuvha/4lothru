import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { syncGuidesToPublic, syncViewerConfigToPublic } from "./configure.js";
import { REPO_ROOT, resolveDiscoveredGuides } from "./validate.js";

const OUTPUT_ROOT = path.join(REPO_ROOT, "dist", "releases");

export interface BuildOptions {
  guidesRoot?: string;
  outputRoot?: string;
}

export function runBuild(options: BuildOptions = {}): void {
  const outputRoot = options.outputRoot ?? OUTPUT_ROOT;
  const catalogOutput = path.join(path.dirname(outputRoot), "index.json");
  const guidesRoot = options.guidesRoot;
  const guides = resolveDiscoveredGuides(guidesRoot);

  if (guides.length === 0) {
    rmSync(outputRoot, { recursive: true, force: true });
    rmSync(catalogOutput, { force: true });
    syncGuidesToPublic({
      projectRoot: path.resolve(outputRoot, "..", ".."),
      outputRoot,
      removeWhenMissing: true,
    });
    syncViewerConfigToPublic({ projectRoot: path.resolve(outputRoot, "..", "..") });
    console.log(`No guides found under ${guidesRoot ?? "guides/releases/"}.`);
    return;
  }

  const failures = guides.filter((result) => !result.success);

  if (failures.length > 0) {
    for (const result of failures) {
      console.error(`✗ ${result.source.release}/${result.source.file}`);
      for (const issue of result.issues) {
        console.error(`  ${issue.path}: ${issue.message}`);
      }
    }

    console.log("");
    console.error("Build failed: one or more guides are invalid.");
    process.exitCode = 1;
    return;
  }

  mkdirSync(path.dirname(outputRoot), { recursive: true });
  const stagingRoot = mkdtempSync(`${outputRoot}.tmp-`);

  for (const result of guides) {
    if (!result.success) continue;

    for (const warning of result.warnings) {
      console.warn(`⚠ ${result.source.release}/${result.source.file} ${warning.path}: ${warning.message}`);
    }

    const outDir = path.join(stagingRoot, result.source.release);
    mkdirSync(outDir, { recursive: true });
    const outFile = path.join(outDir, `${result.guide.id}.json`);
    writeFileSync(outFile, JSON.stringify(result.guide, null, 2));
    console.log(`✓ built ${result.source.release}/${path.basename(outFile)}`);
  }

  rmSync(outputRoot, { recursive: true, force: true });
  renameSync(stagingRoot, outputRoot);
  writeFileSync(
    catalogOutput,
    JSON.stringify(
      guides.map((result) => {
        if (!result.success) return null;
        return {
          id: result.guide.id,
          title: result.guide.title,
          application: result.guide.application,
          release: result.source.release,
          stepCount: result.guide.steps.length,
          startUrl: result.guide.start.url,
          status: result.guide.status,
          ...(result.guide.supersededBy ? { supersededBy: result.guide.supersededBy } : {}),
          ...(result.guide.feature ? { feature: result.guide.feature } : {}),
          ...(result.guide.ticket ? { ticket: result.guide.ticket } : {}),
        };
      }).filter((entry): entry is NonNullable<typeof entry> => entry !== null),
      null,
      2,
    ),
  );

  console.log("");
  console.log(`Built ${guides.length} guide(s) to ${outputRoot}.`);

  const synced = syncGuidesToPublic({
    projectRoot: path.resolve(outputRoot, "..", ".."),
    outputRoot,
  });
  if (synced.targetRoot) {
    console.log(`Synced guide catalog to ${path.relative(process.cwd(), synced.targetRoot) || synced.targetRoot}.`);
  }
  syncViewerConfigToPublic({ projectRoot: path.resolve(outputRoot, "..", "..") });
}
