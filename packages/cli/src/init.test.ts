import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  defaultAnswers,
  buildHealthWorkflow,
  buildPublishWorkflow,
  normalizeCloudApiUrl,
  runInit,
  writeInitFiles,
} from "./init.js";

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

describe("cloud configuration", () => {
  it("normalizes API URLs and defaults localhost to http", () => {
    expect(normalizeCloudApiUrl("https://guides.example.com/")).toBe("https://guides.example.com");
    expect(normalizeCloudApiUrl("localhost:8788")).toBe("http://localhost:8788");
    expect(normalizeCloudApiUrl("guides.example.com")).toBe("https://guides.example.com");
    expect(() => normalizeCloudApiUrl("")).toThrow(/required/);
  });

  it("builds a publish workflow with the secret reference and no literal key", () => {
    const directory = createProject({ "pnpm-lock.yaml": "" });
    const workflow = buildPublishWorkflow(
      {
        ...defaultAnswers(directory),
        cloud: true,
        cloudApiUrl: "https://guides.example.com",
        cloudApplication: "demo-bank",
        cloudRelease: "2026.08.26",
      },
      directory,
    );

    expect(workflow).toContain("pnpm exec 4lothru publish");
    expect(workflow).toContain("GUIDE_CLOUD_API_URL: \"https://guides.example.com\"");
    expect(workflow).toContain("${{ secrets.GUIDE_CLOUD_API_KEY }}");
    expect(workflow).toContain("GUIDE_APPLICATION: \"demo-bank\"");
    expect(workflow).toContain("GUIDE_RELEASE: \"2026.08.26\"");
    expect(workflow).not.toContain("4l_");
  });

  it("writes the cloud config, publish script, workflow, and ignored env file", () => {
    const directory = createProject({ "pnpm-lock.yaml": "" });
    const answers = {
      ...defaultAnswers(directory),
      application: "demo-bank",
      cloud: true,
      cloudApiUrl: "https://guides.example.com",
      cloudApiKey: "4l_test_secret",
      cloudApplication: "demo-bank",
      cloudRelease: "2026.08.26",
      createPublishWorkflow: true,
    };

    const written = writeInitFiles(answers, directory, { force: true });

    expect(written).toContain(path.join(directory, ".github", "workflows", "publish-guides.yml"));
    expect(written).toContain(path.join(directory, ".env.local"));
    expect(JSON.parse(readFileSync(path.join(directory, "4lothru.config.json"), "utf8"))).toMatchObject({
      cloud: {
        apiUrl: "https://guides.example.com",
        application: "demo-bank",
        release: "2026.08.26",
      },
    });

    expect(readFileSync(path.join(directory, ".env.local"), "utf8")).toContain("GUIDE_CLOUD_API_KEY=4l_test_secret");
    expect(readFileSync(path.join(directory, ".gitignore"), "utf8")).toContain(".env.local");
    expect(readFileSync(path.join(directory, ".github", "workflows", "publish-guides.yml"), "utf8")).not.toContain(
      "4l_test_secret",
    );

    const pkg = JSON.parse(readFileSync(path.join(directory, "package.json"), "utf8"));
    expect(pkg.scripts["guides:publish"]).toBe("4lothru publish");
  });

  it("supports non-interactive cloud setup with --yes", async () => {
    const directory = createProject({ "pnpm-lock.yaml": "" });

    const answers = await runInit({
      cwd: directory,
      yes: true,
      cloud: true,
      cloudApiUrl: "https://guides.example.com",
      cloudApiKey: "4l_test_secret",
    });

    expect(answers?.cloud).toBe(true);
    expect(existsSync(path.join(directory, ".github", "workflows", "publish-guides.yml"))).toBe(true);
    expect(readFileSync(path.join(directory, ".env.local"), "utf8")).toContain("4l_test_secret");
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
