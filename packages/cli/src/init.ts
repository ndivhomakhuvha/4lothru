import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { CHECK_CONFIG_FILE, loadCheckConfig } from "./check.js";
import { normalizeCloudApiUrl, writeEnvValues } from "./cloud.js";

export { normalizeCloudApiUrl } from "./cloud.js";

export type PackageManager = "npm" | "pnpm" | "yarn";

export interface InitAnswers {
  application: string;
  baseUrl: string;
  guideBaseUrl: string;
  nightlyScan: boolean;
  createWorkflow: boolean;
  reportToGithubIssues: boolean;
  addCheckScript: boolean;
  addPlaywright: boolean;
  packageManager: PackageManager;
  cloud: boolean;
  cloudApiUrl: string;
  cloudApiKey: string;
  cloudApplication: string;
  cloudRelease: string;
  createPublishWorkflow: boolean;
}

export interface InitOptions {
  cwd?: string;
  yes?: boolean;
  force?: boolean;
  fromInstall?: boolean;
  cloud?: boolean;
  cloudApiUrl?: string;
  cloudApiKey?: string;
}

const HEALTH_WORKFLOW = path.join(".github", "workflows", "guide-health.yml");
const PUBLISH_WORKFLOW = path.join(".github", "workflows", "publish-guides.yml");

function detectPackageManager(cwd: string): PackageManager {
  if (existsSync(path.join(cwd, "pnpm-lock.yaml"))) return "pnpm";
  if (existsSync(path.join(cwd, "yarn.lock"))) return "yarn";
  return "npm";
}

function readPackageName(cwd: string): string {
  try {
    const value = JSON.parse(readFileSync(path.join(cwd, "package.json"), "utf8")) as { name?: unknown };
    if (typeof value.name === "string" && value.name.length > 0) {
      return value.name.replace(/^@[^/]+\//, "");
    }
  } catch {
    // Fall back to the directory name.
  }
  return path.basename(cwd) || "my-app";
}

export function defaultAnswers(cwd = process.cwd()): InitAnswers {
  const config = loadCheckConfig(cwd);
  const baseUrl = config.baseUrl ?? process.env.GUIDE_TARGET_BASE_URL ?? "http://localhost:3000";
  const application = config.application ?? readPackageName(cwd);
  const cloudApiUrl = config.cloud?.apiUrl ?? process.env.GUIDE_CLOUD_API_URL ?? "";

  return {
    application,
    baseUrl,
    guideBaseUrl: config.guideBaseUrl ?? `${baseUrl.replace(/\/$/, "")}/guides`,
    nightlyScan: true,
    createWorkflow: true,
    reportToGithubIssues: true,
    addCheckScript: true,
    addPlaywright: true,
    packageManager: detectPackageManager(cwd),
    cloud: Boolean(cloudApiUrl),
    cloudApiUrl,
    cloudApiKey: "",
    cloudApplication: config.cloud?.application ?? application,
    cloudRelease: config.cloud?.release ?? "",
    createPublishWorkflow: true,
  };
}

async function askText(
  rl: ReturnType<typeof createInterface>,
  question: string,
  defaultValue: string,
): Promise<string> {
  const hint = defaultValue ? ` (${defaultValue})` : "";
  const answer = (await rl.question(`${question}${hint}: `)).trim();
  return answer || defaultValue;
}

async function askBoolean(
  rl: ReturnType<typeof createInterface>,
  question: string,
  defaultValue: boolean,
): Promise<boolean> {
  const hint = defaultValue ? " (Y/n)" : " (y/N)";
  const answer = (await rl.question(`${question}${hint}: `)).trim();
  if (!answer) return defaultValue;
  return /^y(es)?$/i.test(answer);
}

export function buildHealthWorkflow(answers: InitAnswers, cwd = process.cwd()): string {
  const pm = answers.packageManager;
  const setup =
    pm === "pnpm"
      ? `      - uses: pnpm/action-setup@v4
        with:
          run_install: false
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: pnpm`
      : pm === "yarn"
        ? `      - run: corepack enable
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: yarn`
        : `      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm`;

  const install =
    pm === "pnpm"
      ? "pnpm install --frozen-lockfile"
      : pm === "yarn"
        ? "yarn install"
        : existsSync(path.join(cwd, "package-lock.json"))
          ? "npm ci"
          : "npm install";

  const installBrowser =
    pm === "pnpm"
      ? "pnpm exec playwright install --with-deps chromium"
      : pm === "yarn"
        ? "yarn playwright install --with-deps chromium"
        : "npx playwright install --with-deps chromium";

  const check =
    pm === "pnpm"
      ? "pnpm exec 4lothru check --json > guide-health.json"
      : pm === "yarn"
        ? "yarn 4lothru check --json > guide-health.json"
        : "npx 4lothru check --json > guide-health.json";

  const reportSteps = answers.reportToGithubIssues
    ? `
      - name: Report a failed check
        if: steps.check.outcome == 'failure'
        env:
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
        shell: bash
        run: |
          title="Guide health check failed"
          existing="$(gh issue list --state open --search "$title in:title" --json number --jq '.[0].number // empty')"
          {
            echo "The scheduled guide health check failed on $(date -u +%F)."
            echo ""
            echo "Workflow run: $GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID"
            if [ -f guide-health.json ]; then
              echo ""
              echo '\`\`\`json'
              cat guide-health.json
              echo '\`\`\`'
            fi
          } > issue-body.md
          if [ -n "$existing" ]; then
            gh issue comment "$existing" --body-file issue-body.md
          else
            gh issue create --title "$title" --body-file issue-body.md
          fi

      - name: Close a recovered issue
        if: steps.check.outcome == 'success'
        env:
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
        shell: bash
        run: |
          title="Guide health check failed"
          existing="$(gh issue list --state open --search "$title in:title" --json number --jq '.[0].number // empty')"
          if [ -n "$existing" ]; then
            gh issue close "$existing" --comment "Guide health check passed again on $(date -u +%F)."
          fi
`
    : "";

  const failStep = answers.reportToGithubIssues
    ? `
      - name: Fail when guides are unhealthy
        if: steps.check.outcome == 'failure'
        run: exit 1
`
    : "";

  return `name: Guide health

on:
  schedule:
    - cron: "0 4 * * *"
  workflow_dispatch:

permissions:
  contents: read
  issues: ${answers.reportToGithubIssues ? "write" : "read"}

concurrency:
  group: guide-health
  cancel-in-progress: false

jobs:
  check:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    env:
      GUIDE_TARGET_BASE_URL: \${{ vars.GUIDE_TARGET_BASE_URL }}
      GUIDE_APPLICATION: \${{ vars.GUIDE_APPLICATION }}
      GUIDE_BASE_URL: \${{ vars.GUIDE_BASE_URL }}
    steps:
      - uses: actions/checkout@v4
${setup}

      - name: Install dependencies
        run: ${install}

      - name: Install Playwright browser
        run: ${installBrowser}

      - name: Run guide checks
        id: check
        continue-on-error: ${answers.reportToGithubIssues}
        run: ${check}

      - name: Upload guide health report
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: guide-health
          path: guide-health.json
          if-no-files-found: ignore
${reportSteps}${failStep}`;
}

export function buildPublishWorkflow(answers: InitAnswers, cwd = process.cwd()): string {
  const pm = answers.packageManager;
  const setup =
    pm === "pnpm"
      ? `      - uses: pnpm/action-setup@v4
        with:
          run_install: false
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: pnpm`
      : pm === "yarn"
        ? `      - run: corepack enable
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: yarn`
        : `      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm`;

  const install =
    pm === "pnpm"
      ? "pnpm install --frozen-lockfile"
      : pm === "yarn"
        ? "yarn install"
        : existsSync(path.join(cwd, "package-lock.json"))
          ? "npm ci"
          : "npm install";

  const publish =
    pm === "pnpm"
      ? "pnpm exec 4lothru publish"
      : pm === "yarn"
        ? "yarn 4lothru publish"
        : "npx 4lothru publish";

  const applicationLine = answers.cloudApplication
    ? `      GUIDE_APPLICATION: "${answers.cloudApplication}"\n`
    : "";
  const releaseLine = answers.cloudRelease ? `      GUIDE_RELEASE: "${answers.cloudRelease}"\n` : "";

  return `name: Publish guides

on:
  push:
    branches: [main]
    paths:
      - "guides/releases/**"
      - ".github/workflows/publish-guides.yml"
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: publish-guides
  cancel-in-progress: true

jobs:
  publish:
    name: Publish to cloud
    runs-on: ubuntu-latest
    timeout-minutes: 10
    env:
      GUIDE_CLOUD_API_URL: "${answers.cloudApiUrl}"
      GUIDE_CLOUD_API_KEY: \${{ secrets.GUIDE_CLOUD_API_KEY }}
${applicationLine}${releaseLine}    steps:
      - uses: actions/checkout@v4
${setup}

      - name: Install dependencies
        run: ${install}

      - name: Publish guides
        run: ${publish}
`;
}

function updatePackageJson(cwd: string, answers: InitAnswers): void {
  const file = path.join(cwd, "package.json");
  if (!existsSync(file)) return;

  let pkg: Record<string, unknown>;
  try {
    pkg = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch {
    return;
  }

  if (answers.addCheckScript) {
    const scripts = (pkg.scripts && typeof pkg.scripts === "object" ? pkg.scripts : {}) as Record<string, string>;
    scripts["guides:check"] = "4lothru check";
    pkg.scripts = scripts;
  }

  if (answers.cloud) {
    const scripts = (pkg.scripts && typeof pkg.scripts === "object" ? pkg.scripts : {}) as Record<string, string>;
    scripts["guides:publish"] = "4lothru publish";
    pkg.scripts = scripts;
  }

  if (answers.addPlaywright) {
    const devDependencies = (
      pkg.devDependencies && typeof pkg.devDependencies === "object" ? pkg.devDependencies : {}
    ) as Record<string, string>;
    devDependencies["@playwright/test"] ??= "^1.47.2";
    pkg.devDependencies = devDependencies;
  }

  writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
}

export function writeInitFiles(answers: InitAnswers, cwd = process.cwd(), options: { force?: boolean } = {}): string[] {
  const written: string[] = [];
  const configFile = path.join(cwd, CHECK_CONFIG_FILE);

  if (existsSync(configFile) && !options.force) {
    throw new Error(`${CHECK_CONFIG_FILE} already exists. Re-run with --force to overwrite it.`);
  }

  const config: Record<string, unknown> = {
    application: answers.application,
    baseUrl: answers.baseUrl,
    guideBaseUrl: answers.guideBaseUrl,
    nightlyScan: answers.nightlyScan,
    health: { githubIssues: answers.reportToGithubIssues },
  };
  if (answers.cloud && answers.cloudApiUrl) {
    config.cloud = {
      apiUrl: answers.cloudApiUrl,
      ...(answers.cloudApplication ? { application: answers.cloudApplication } : {}),
      ...(answers.cloudRelease ? { release: answers.cloudRelease } : {}),
    };
  }

  writeFileSync(configFile, `${JSON.stringify(config, null, 2)}\n`);
  written.push(configFile);

  if (answers.nightlyScan && answers.createWorkflow) {
    const workflowFile = path.join(cwd, HEALTH_WORKFLOW);
    mkdirSync(path.dirname(workflowFile), { recursive: true });
    writeFileSync(workflowFile, buildHealthWorkflow(answers, cwd));
    written.push(workflowFile);
  }

  if (answers.cloud && answers.cloudApiUrl && answers.createPublishWorkflow) {
    const workflowFile = path.join(cwd, PUBLISH_WORKFLOW);
    mkdirSync(path.dirname(workflowFile), { recursive: true });
    writeFileSync(workflowFile, buildPublishWorkflow(answers, cwd));
    written.push(workflowFile);
  }

  if (answers.cloud && answers.cloudApiUrl && answers.cloudApiKey) {
    const envFile = writeEnvValues(cwd, {
      GUIDE_CLOUD_API_URL: answers.cloudApiUrl,
      GUIDE_CLOUD_API_KEY: answers.cloudApiKey,
    });
    written.push(envFile);
  }

  updatePackageJson(cwd, answers);
  return written;
}

function printCloudNextSteps(answers: InitAnswers): void {
  if (!answers.cloud || !answers.cloudApiUrl) return;
  console.log("");
  console.log("Cloud publishing:");
  console.log(`  API URL: ${answers.cloudApiUrl}`);
  if (answers.cloudApiKey) {
    console.log("  Saved GUIDE_CLOUD_API_KEY to .env.local.");
  } else {
    console.log("  For local publishes, put GUIDE_CLOUD_API_KEY in .env or export it.");
  }
  console.log("  Add GUIDE_CLOUD_API_KEY as a GitHub Actions repository secret for CI.");
}

export async function runInit(options: InitOptions = {}): Promise<InitAnswers | null> {
  const cwd = options.cwd ?? process.cwd();
  const defaults = defaultAnswers(cwd);
  const configExists = existsSync(path.join(cwd, CHECK_CONFIG_FILE));

  if (options.yes) {
    const answers = { ...defaults };
    if (options.cloud) {
      answers.cloud = true;
      answers.cloudApiUrl = normalizeCloudApiUrl(
        options.cloudApiUrl ?? process.env.GUIDE_CLOUD_API_URL ?? defaults.cloudApiUrl,
      );
      answers.cloudApiKey = options.cloudApiKey ?? process.env.GUIDE_CLOUD_API_KEY ?? "";
      answers.cloudApplication = answers.cloudApplication || answers.application;
      answers.createPublishWorkflow = true;
    } else if (options.cloudApiUrl) {
      throw new Error("Pass --cloud together with --api-url.");
    }
    writeInitFiles(answers, cwd, { force: options.force || !configExists });
    printCloudNextSteps(answers);
    return answers;
  }

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error("No interactive terminal available. Re-run with `4lothru init --yes`.");
  }

  const rl = createInterface({ input: process.stdin, output: process.stdout });

  try {
    if (options.fromInstall) {
      console.log("");
      console.log("4lothru can create a small config and a nightly guide health workflow.");
      const setupNow = await askBoolean(rl, "Run setup now?", true);
      if (!setupNow) {
        console.log("Skipped. Run `npx 4lothru init` whenever you are ready.");
        return null;
      }
    }

    if (configExists && !options.force) {
      const reconfigure = await askBoolean(rl, `${CHECK_CONFIG_FILE} already exists. Reconfigure it?`, false);
      if (!reconfigure) {
        console.log(`Keeping the existing ${CHECK_CONFIG_FILE}.`);
        return null;
      }
    }

    const application = await askText(rl, "Guide application name", defaults.application);
    const baseUrl = await askText(rl, "Application base URL for checks", defaults.baseUrl);
    const guideBaseUrl = await askText(rl, "Guide catalog base URL", `${baseUrl.replace(/\/$/, "")}/guides`);
    const nightlyScan = await askBoolean(rl, "Enable a nightly guide health scan?", true);
    const createWorkflow = nightlyScan
      ? await askBoolean(rl, "Create .github/workflows/guide-health.yml?", true)
      : false;
    const reportToGithubIssues = nightlyScan
      ? await askBoolean(rl, "Open a GitHub issue when the scan fails?", true)
      : false;
    const addCheckScript = await askBoolean(rl, "Add a `guides:check` script to package.json?", true);
    const addPlaywright = nightlyScan
      ? true
      : await askBoolean(rl, "Add @playwright/test for browser checks?", true);

    const cloud = options.cloud ?? (await askBoolean(rl, "Publish guides to a 4lothru cloud workspace?", defaults.cloud));
    let cloudApiUrl = "";
    let cloudApiKey = "";
    let cloudApplication = application;
    let cloudRelease = "";
    let createPublishWorkflow = false;
    if (cloud) {
      const enteredApiUrl =
        options.cloudApiUrl ??
        (await askText(rl, "Cloud API URL", defaults.cloudApiUrl || "http://localhost:8788"));
      cloudApiUrl = normalizeCloudApiUrl(enteredApiUrl);
      const existingKey = process.env.GUIDE_CLOUD_API_KEY ?? "";
      cloudApiKey = await askText(
        rl,
        existingKey
          ? "Workspace API key (already set; press Enter to keep)"
          : "Workspace API key (optional, saved to .env.local)",
        "",
      );
      cloudApiKey ||= existingKey;
      cloudApplication = await askText(
        rl,
        "Guide application for cloud publishes",
        defaults.cloudApplication || application,
      );
      cloudRelease = await askText(rl, "Only publish one release? (optional)", defaults.cloudRelease);
      createPublishWorkflow = await askBoolean(rl, "Create .github/workflows/publish-guides.yml?", true);
    }

    const answers: InitAnswers = {
      application,
      baseUrl,
      guideBaseUrl,
      nightlyScan,
      createWorkflow,
      reportToGithubIssues,
      addCheckScript,
      addPlaywright,
      packageManager: defaults.packageManager,
      cloud,
      cloudApiUrl,
      cloudApiKey,
      cloudApplication,
      cloudRelease,
      createPublishWorkflow,
    };

    console.log("");
    console.log(`Application:  ${answers.application}`);
    console.log(`Base URL:     ${answers.baseUrl}`);
    console.log(`Guide URL:    ${answers.guideBaseUrl}`);
    console.log(`Nightly scan: ${answers.nightlyScan ? "yes" : "no"}`);
    console.log(`Cloud:        ${answers.cloud ? answers.cloudApiUrl : "no"}`);
    console.log("");

    const write = await askBoolean(rl, "Write these files?", true);
    if (!write) {
      console.log("Nothing was written.");
      return null;
    }

    const written = writeInitFiles(answers, cwd, { force: true });
    console.log("");
    for (const file of written) console.log(`✓ ${path.relative(cwd, file)}`);
    printCloudNextSteps(answers);
    if (answers.addPlaywright) {
      const install =
        answers.packageManager === "pnpm"
          ? "pnpm install"
          : answers.packageManager === "yarn"
            ? "yarn install"
            : "npm install";
      const browserInstall =
        answers.packageManager === "pnpm"
          ? "pnpm exec playwright install chromium"
          : answers.packageManager === "yarn"
            ? "yarn playwright install chromium"
            : "npx playwright install chromium";
      console.log(`\nRun \`${install}\` to install @playwright/test, then \`${browserInstall}\`.`);
    }
    return answers;
  } finally {
    rl.close();
  }
}
