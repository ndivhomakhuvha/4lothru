import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { defaultAnswers, buildHealthWorkflow, runInit, writeInitFiles } from "./init.js";

const tempDirectories: string[] = [];

function createProject(files: Record<string, string> = {}): string {
  const directory = mkdtempSync(path.join(tmpdir(), "trail-init-"));
  tempDirectories.push(directory);
  writeFileSync(
    path.join(directory, "package.json"),
    JSON.stringify({ name: "@example/my-app", scripts: { test: "node --test" } }),
  );
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(directory, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  return directory;
}

afterEach(() => {
  for (const directory of tempDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("defaultAnswers", () => {
  it("detects the application name and package manager", () => {
    const directory = createProject({ "pnpm-lock.yaml": "" });

    const answers = defaultAnswers(directory);

    expect(answers.application).toBe("my-app");
    expect(answers.packageManager).toBe("pnpm");
    expect(answers.guideBaseUrl).toMatch(/\/guides$/);
  });

  it("reuses values from an existing config", () => {
    const directory = createProject({
      "4lothru.config.json": JSON.stringify({
        application: "demo-bank",
        baseUrl: "https://staging.example.com",
        guideBaseUrl: "https://staging.example.com/assets/guides",
      }),
    });

    const answers = defaultAnswers(directory);

    expect(answers.application).toBe("demo-bank");
    expect(answers.baseUrl).toBe("https://staging.example.com");
    expect(answers.guideBaseUrl).toBe("https://staging.example.com/assets/guides");
  });
});

describe("buildHealthWorkflow", () => {
  it("uses the project package manager and reports failures as issues", () => {
    const directory = createProject({ "pnpm-lock.yaml": "" });
    const workflow = buildHealthWorkflow(
      {
        ...defaultAnswers(directory),
        application: "demo-bank",
        baseUrl: "https://staging.example.com",
      },
      directory,
    );

    expect(workflow).toContain("pnpm exec 4lothru check");
    expect(workflow).toContain("permissions:");
    expect(workflow).toContain("issues: write");
    expect(workflow).toContain("gh issue create");
    expect(workflow).toContain("cron:");
  });

  it("omits issue reporting when it is disabled", () => {
    const directory = createProject();
    const workflow = buildHealthWorkflow(
      { ...defaultAnswers(directory), reportToGithubIssues: false },
      directory,
    );

    expect(workflow).not.toContain("gh issue create");
    expect(workflow).toContain("issues: read");
  });
});

describe("writeInitFiles", () => {
  it("writes the config, workflow, and package scripts", () => {
    const directory = createProject();
    const answers = { ...defaultAnswers(directory), application: "demo-bank", baseUrl: "https://staging.example.com" };

    const written = writeInitFiles(answers, directory, { force: true });

    expect(written).toContain(path.join(directory, "4lothru.config.json"));
    expect(written).toContain(path.join(directory, ".github", "workflows", "guide-health.yml"));
    expect(JSON.parse(readFileSync(path.join(directory, "4lothru.config.json"), "utf8"))).toMatchObject({
      application: "demo-bank",
      baseUrl: "https://staging.example.com",
      nightlyScan: true,
    });

    const pkg = JSON.parse(readFileSync(path.join(directory, "package.json"), "utf8"));
    expect(pkg.scripts["guides:check"]).toBe("4lothru check");
    expect(pkg.devDependencies["@playwright/test"]).toBeTypeOf("string");
    expect(pkg.allowScripts["4lothru"]).toBe(true);
  });

  it("does not override an explicit 4lothru script denial", () => {
    const directory = createProject({
      "package.json": JSON.stringify({
        name: "app",
        allowScripts: { "4lothru@0.5.2": false },
      }),
    });

    writeInitFiles(defaultAnswers(directory), directory, { force: true });

    const pkg = JSON.parse(readFileSync(path.join(directory, "package.json"), "utf8"));
    expect(pkg.allowScripts).toEqual({ "4lothru@0.5.2": false });
  });

  it("refuses to overwrite an existing config without force", () => {
    const directory = createProject({ "4lothru.config.json": "{}" });

    expect(() => writeInitFiles(defaultAnswers(directory), directory)).toThrow(/already exists/);
  });

  it("supports non-interactive setup with --yes", async () => {
    const directory = createProject({ "yarn.lock": "" });

    const answers = await runInit({ cwd: directory, yes: true });

    expect(answers?.packageManager).toBe("yarn");
    expect(existsSync(path.join(directory, "4lothru.config.json"))).toBe(true);
    expect(existsSync(path.join(directory, ".github", "workflows", "guide-health.yml"))).toBe(true);
  });
});
