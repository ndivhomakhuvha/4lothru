import { resolveDiscoveredGuides } from "./validate.js";
import { loadCheckConfig } from "./check.js";
import type { Guide } from "@4lothru/guide-schema";

export interface PublishOptions {
  apiUrl?: string;
  apiKey?: string;
  cwd?: string;
  guidesRoot?: string;
  application?: string;
  release?: string;
  guide?: string;
  dryRun?: boolean;
}

interface PublishResult {
  release: string;
  id: string;
  status: "published" | "failed" | "skipped";
  message?: string;
}

export async function publishGuides(options: PublishOptions = {}): Promise<PublishResult[]> {
  const config = loadCheckConfig(options.cwd);
  const apiUrl = (options.apiUrl ?? process.env.GUIDE_CLOUD_API_URL ?? config.cloud?.apiUrl ?? "").replace(
    /\/$/,
    "",
  );
  const apiKey = options.apiKey ?? process.env.GUIDE_CLOUD_API_KEY ?? "";
  const application = options.application ?? process.env.GUIDE_APPLICATION ?? config.cloud?.application;
  const release = options.release ?? process.env.GUIDE_RELEASE ?? config.cloud?.release;
  if (!apiUrl) throw new Error("Missing --api-url (or GUIDE_CLOUD_API_URL).");
  if (!apiKey && !options.dryRun) throw new Error("Missing --api-key (or GUIDE_CLOUD_API_KEY).");

  const results = resolveDiscoveredGuides(options.guidesRoot);
  const failures = results.filter((result) => !result.success);
  if (failures.length > 0) {
    for (const failure of failures) {
      if (failure.success) continue;
      console.error(`✗ ${failure.source.release}/${failure.source.file}`);
      for (const issue of failure.issues) console.error(`  ${issue.path}: ${issue.message}`);
    }
    throw new Error("Publish aborted because one or more guides are invalid.");
  }

  const selected = results.filter((result): result is Extract<typeof result, { success: true }> => {
    if (!result.success) return false;
    return (
      (!application || result.guide.application === application) &&
      (!release || result.source.release === release) &&
      (!options.guide || result.guide.id === options.guide)
    );
  });

  if (selected.length === 0) throw new Error("No guides matched the requested filters.");

  const published: PublishResult[] = [];
  for (const entry of selected) {
    const guide: Guide = entry.guide;
    const release = entry.source.release;
    if (!isValidReleasePath(release) || !isValidReleasePath(guide.id)) {
      published.push({ release, id: guide.id, status: "failed", message: "Unsafe release or guide id." });
      continue;
    }

    if (options.dryRun) {
      console.log(`• would publish ${release}/${guide.id}`);
      published.push({ release, id: guide.id, status: "skipped", message: "dry run" });
      continue;
    }

    try {
      const response = await fetch(
        `${apiUrl}/api/guides/${encodeURIComponent(release)}/${encodeURIComponent(guide.id)}`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            "x-4lothru-key": apiKey,
          },
          body: JSON.stringify(guide),
        },
      );

      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        published.push({
          release,
          id: guide.id,
          status: "failed",
          message: body.error ?? `HTTP ${response.status}`,
        });
        console.log(`✗ ${release}/${guide.id}: ${body.error ?? `HTTP ${response.status}`}`);
      } else {
        published.push({ release, id: guide.id, status: "published" });
        console.log(`✓ ${release}/${guide.id}`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      published.push({ release, id: guide.id, status: "failed", message });
      console.log(`✗ ${release}/${guide.id}: ${message}`);
    }
  }

  return published;
}

function isValidReleasePath(value: string): boolean {
  return value.length > 0 && value !== "." && value !== ".." && !/[\\/]/.test(value);
}

export async function runPublish(options: PublishOptions = {}): Promise<void> {
  try {
    const results = await publishGuides(options);
    const failed = results.filter((result) => result.status === "failed").length;
    console.log("");
    console.log(`${results.length - failed} guide(s) published, ${failed} failed.`);
    if (failed > 0) process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
