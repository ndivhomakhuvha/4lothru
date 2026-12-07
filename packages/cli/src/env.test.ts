import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadEnvFiles } from "./env.js";

const tempDirectories: string[] = [];
const keys = ["TRAIL_TEST_ENV_KEY", "TRAIL_TEST_LOCAL_KEY", "TRAIL_TEST_COMMENT_KEY", "TRAIL_TEST_EXPORT_KEY"];

function createProject(files: Record<string, string>): string {
  const directory = mkdtempSync(path.join(tmpdir(), "trail-env-"));
  tempDirectories.push(directory);
  for (const [name, content] of Object.entries(files)) writeFileSync(path.join(directory, name), content);
  return directory;
}

afterEach(() => {
  for (const directory of tempDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
  for (const key of keys) delete process.env[key];
});

describe("loadEnvFiles", () => {
  it("loads .env and lets .env.local win without overriding existing variables", () => {
    const directory = createProject({
      ".env": ["TRAIL_TEST_ENV_KEY=from-env", "TRAIL_TEST_COMMENT_KEY=value # comment"].join("\n"),
      ".env.local": ["TRAIL_TEST_LOCAL_KEY=from-local", 'TRAIL_TEST_EXPORT_KEY="exported"'].join("\n"),
    });
    process.env.TRAIL_TEST_LOCAL_KEY = "already-set";

    loadEnvFiles(directory);

    expect(process.env.TRAIL_TEST_ENV_KEY).toBe("from-env");
    expect(process.env.TRAIL_TEST_LOCAL_KEY).toBe("already-set");
    expect(process.env.TRAIL_TEST_COMMENT_KEY).toBe("value");
    expect(process.env.TRAIL_TEST_EXPORT_KEY).toBe("exported");
  });
});
