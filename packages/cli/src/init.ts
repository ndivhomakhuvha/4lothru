import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { CHECK_CONFIG_FILE, loadCheckConfig } from "./check.js";
import { configureProject } from "./configure.js";

export {
  configureProject,
  clearStaleDevServerCaches,
  ensureDevServerScript,
  syncGuidesToPublic,
  syncViewerConfigToPublic,
} from "./configure.js";
export {
  detectFrameworkEntries,
  hasViewerRoute,
  instrumentAngularRoutesSource,
  instrumentAngularViewerRoute,
  instrumentFrameworkEntry,
  instrumentSource,
} from "./instrument.js";
export type { FrameworkName, InstrumentedFile, InstrumentResult } from "./instrument.js";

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
}

export interface InitOptions {
  cwd?: string;
  yes?: boolean;
  force?: boolean;
  fromInstall?: boolean;
}

const HEALTH_WORKFLOW = path.join(".github", "workflows", "guide-health.yml");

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
    scripts["guides:api"] = "4lothru api";
    scripts["guides:dev"] = "4lothru dev";
    pkg.scripts = scripts;
  }

  if (answers.addPlaywright) {
    const devDependencies = (
      pkg.devDependencies && typeof pkg.devDependencies === "object" ? pkg.devDependencies : {}
    ) as Record<string, string>;
    devDependencies["@playwright/test"] ??= "^1.47.2";
    pkg.devDependencies = devDependencies;
  }

  const allowScripts = (
    pkg.allowScripts && typeof pkg.allowScripts === "object" ? pkg.allowScripts : {}
  ) as Record<string, unknown>;
  const explicitlyDenied = Object.entries(allowScripts).some(
    ([key, value]) => (key === "4lothru" || key.startsWith("4lothru@")) && value === false,
  );
  if (!explicitlyDenied) allowScripts["4lothru"] = true;
  if (Object.keys(allowScripts).length > 0) pkg.allowScripts = allowScripts;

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

  writeFileSync(configFile, `${JSON.stringify(config, null, 2)}\n`);
  written.push(configFile);

  if (answers.nightlyScan && answers.createWorkflow) {
    const workflowFile = path.join(cwd, HEALTH_WORKFLOW);
    mkdirSync(path.dirname(workflowFile), { recursive: true });
    writeFileSync(workflowFile, buildHealthWorkflow(answers, cwd));
    written.push(workflowFile);
  }

  updatePackageJson(cwd, answers);

  const configuration = configureProject(cwd);
  for (const file of [...configuration.instrumentation.files, ...configuration.angularRoutes]) {
    if (file.changed) written.push(file.file);
  }
  return written;
}

export async function runInit(options: InitOptions = {}): Promise<InitAnswers | null> {
  const cwd = options.cwd ?? process.cwd();
  const defaults = defaultAnswers(cwd);
  const configExists = existsSync(path.join(cwd, CHECK_CONFIG_FILE));

  if (options.fromInstall) {
    const configuration = configureProject(cwd);
    for (const file of configuration.instrumentation.files) {
      if (file.changed) console.log(`✓ Added Trail.init() to ${path.relative(cwd, file.file)}`);
    }
    for (const file of configuration.angularRoutes) {
      if (file.changed) console.log(`✓ Added /4lothru route to ${path.relative(cwd, file.file)}`);
    }
    if (configuration.devServer?.changed) {
      console.log(
        `✓ Wrapped npm run ${configuration.devServer.script} to start the local 4lothru short-link server automatically`,
      );
    }
    if (configuration.guides.targetRoot) {
      console.log(`✓ Published built guides to ${path.relative(cwd, configuration.guides.targetRoot)}`);
    }
    if (configuration.clearedCaches.length > 0) {
      console.log("✓ Cleared stale dev-server cache. Restart your dev server if it is running.");
    }
    if (configuration.instrumentation.files.length === 0) {
      console.log(
        '4lothru installed. Could not detect a React or Angular entry file; add `import { Trail } from "4lothru";` and `void Trail.init();` to your app entry.',
      );
    }
    const isCi = Boolean(process.env.CI) || Boolean(process.env.CONTINUOUS_INTEGRATION);
    const interactive = Boolean(process.stdin.isTTY) && Boolean(process.stdout.isTTY) && !isCi;
    if (!interactive || configExists) return null;
  }

  if (options.yes) {
    const answers = { ...defaults };
    writeInitFiles(answers, cwd, { force: options.force || !configExists });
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
    };

    console.log("");
    console.log(`Application:  ${answers.application}`);
    console.log(`Base URL:     ${answers.baseUrl}`);
    console.log(`Guide URL:    ${answers.guideBaseUrl}`);
    console.log(`Nightly scan: ${answers.nightlyScan ? "yes" : "no"}`);
    console.log("");

    const write = await askBoolean(rl, "Write these files?", true);
    if (!write) {
      console.log("Nothing was written.");
      return null;
    }

    const written = writeInitFiles(answers, cwd, { force: true });
    console.log("");
    for (const file of written) console.log(`✓ ${path.relative(cwd, file)}`);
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
