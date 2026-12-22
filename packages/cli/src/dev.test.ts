import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { detectDevServerCommand, detectPackageManager } from "./dev.js";

const directories: string[] = [];

function createProject(files: Record<string, string>): string {
  const directory = mkdtempSync(path.join(tmpdir(), "4lothru-dev-"));
  directories.push(directory);
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(path.join(directory, name), content);
  }
  return directory;
}

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("4lothru dev command helpers", () => {
  it("detects the package manager from lockfiles", () => {
    expect(detectPackageManager(createProject({ "pnpm-lock.yaml": "" }))).toBe("pnpm");
    expect(detectPackageManager(createProject({ "yarn.lock": "" }))).toBe("yarn");
    expect(detectPackageManager(createProject({}))).toBe("npm");
  });

  it("detects a dev server command and skips scripts already wrapped by 4lothru", () => {
    const directory = createProject({
      "package.json": JSON.stringify({
        scripts: {
          dev: "4lothru dev -- vite",
          start: "ng serve",
        },
      }),
    });
    expect(detectDevServerCommand(directory)).toEqual(["npm", "run", "start"]);
  });
});
