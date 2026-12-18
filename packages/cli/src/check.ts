import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Browser, Locator, Page } from "@playwright/test";
import type { Guide, GuideStep, StepCondition, Target } from "@4lothru/guide-schema";

const DEFAULT_TIMEOUT_MS = 15_000;
export const CHECK_CONFIG_FILE = "4lothru.config.json";

export interface CheckConfig {
  application?: string;
  baseUrl?: string;
  guideBaseUrl?: string;
}

export interface CheckOptions {
  cwd?: string;
  baseUrl?: string;
  guideBaseUrl?: string;
  application?: string;
  release?: string;
  guide?: string;
  timeout?: number;
  headed?: boolean;
  json?: boolean;
}

export interface CheckResult {
  id: string;
  release: string;
  application: string;
  status: "passed" | "failed";
  startUrl?: string;
  step?: string;
  error?: string;
  detail?: string;
  durationMs: number;
}

interface CatalogEntry {
  id: string;
  release: string;
  application: string;
  startUrl: string;
}

export function loadCheckConfig(cwd = process.cwd()): CheckConfig {
  const file = path.join(cwd, CHECK_CONFIG_FILE);
  if (!existsSync(file)) return {};

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${CHECK_CONFIG_FILE} is not valid JSON: ${error instanceof Error ? error.message : error}`);
  }

  if (!parsed || typeof parsed !== "object") return {};
  const value = parsed as Record<string, unknown>;
  return {
    application: typeof value.application === "string" ? value.application : undefined,
    baseUrl: typeof value.baseUrl === "string" ? value.baseUrl : undefined,
    guideBaseUrl: typeof value.guideBaseUrl === "string" ? value.guideBaseUrl : undefined,
  };
}

/** Keep the guide's path but move it onto the environment being checked. */
export function rewriteStartUrl(startUrl: string, baseUrl: string): URL {
  const start = new URL(startUrl, baseUrl);
  const base = new URL(baseUrl);
  const prefix = base.pathname.replace(/\/$/, "");

  start.protocol = base.protocol;
  start.username = base.username;
  start.password = base.password;
  start.hostname = base.hostname;
  start.port = base.port;
  if (prefix) start.pathname = `${prefix}${start.pathname}`;
  return start;
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} returned ${response.status}.`);
  return response.json();
}

function targetLocator(page: Page, target: Target): Locator {
  if (target.testId) return page.getByTestId(target.testId);
  if (target.role && target.name) {
    return page.getByRole(target.role as Parameters<Page["getByRole"]>[0], { name: target.name });
  }
  if (target.label) return page.getByLabel(target.label);
  if (target.text) return page.getByText(target.text, { exact: true });
  if (target.selector) return page.locator(target.selector);
  throw new Error("Guide target has no supported locator strategy.");
}

function stepTarget(step: GuideStep): Target | undefined {
  return "target" in step && step.target ? step.target : undefined;
}

async function waitForNextStep(
  page: Page,
  index: number,
  total: number,
  nextStep: GuideStep | undefined,
  timeout: number,
): Promise<void> {
  if (index < total - 1) {
    const nextTarget = nextStep ? stepTarget(nextStep) : undefined;
    if (nextTarget) {
      await targetLocator(page, nextTarget).first().waitFor({ state: "visible", timeout });
    } else {
      await page.getByText(`Step ${index + 2} of ${total}`).waitFor({ state: "visible", timeout });
    }
    return;
  }

  await page.getByText("4lothru Guide Complete").waitFor({ state: "visible", timeout });
}

async function waitForCondition(
  page: Page,
  condition: StepCondition,
  stepTimeout: number | undefined,
): Promise<boolean> {
  const timeout = condition.timeoutMs ?? stepTimeout ?? 1500;
  const started = Date.now();
  while (Date.now() - started <= timeout) {
    const presentOk =
      !condition.present ||
      (await targetLocator(page, condition.present)
        .first()
        .isVisible()
        .catch(() => false));
    if (!presentOk) {
      await page.waitForTimeout(100);
      continue;
    }
    const absentOk =
      !condition.absent ||
      !(await targetLocator(page, condition.absent)
        .first()
        .isVisible()
        .catch(() => false));
    if (absentOk) return true;
    await page.waitForTimeout(100);
  }
  return false;
}

async function advance(
  page: Page,
  step: GuideStep,
  index: number,
  total: number,
  nextStep: GuideStep | undefined,
  timeout: number,
): Promise<void> {
  if ("autoAdvance" in step && step.autoAdvance) {
    await waitForNextStep(page, index, total, nextStep, timeout);
    return;
  }
  await page.locator(".tg-next-btn").click();
}

async function runStep(
  page: Page,
  step: GuideStep,
  index: number,
  total: number,
  nextStep: GuideStep | undefined,
  timeout: number,
  baseUrl: string,
): Promise<void> {
  if (step.action === "navigate") {
    const destination = rewriteStartUrl(step.url, baseUrl);
    if (new URL(page.url()).pathname === destination.pathname) {
      await page.locator(".tg-next-btn").click();
      return;
    }

    await page.waitForURL((url) => url.pathname === destination.pathname, { timeout });
    await page.locator(".tg-panel").waitFor({ state: "visible", timeout });
    await page.getByText(`Step ${index + 2} of ${total}`).waitFor({ state: "visible", timeout });
    return;
  }

  const target = stepTarget(step);
  if (target) {
    const locator = targetLocator(page, target).first();
    await locator.waitFor({ state: "visible", timeout });

    if (step.action === "click") {
      await locator.click({ force: true });
    } else if (step.action === "input") {
      await locator.fill(step.value);
      await locator.blur();
    } else if (step.action === "select") {
      await locator.selectOption(step.value);
      await locator.blur();
    }
  }

  await advance(page, step, index, total, nextStep, timeout);
}

async function errorDetail(page: Page): Promise<string> {
  try {
    const message = await page.locator(".tg-error .tg-instruction").textContent({ timeout: 500 }).catch(() => null);
    if (message) return message.trim();
    const detail = await page.locator(".tg-error-detail").textContent({ timeout: 500 }).catch(() => null);
    if (detail) return detail.trim();
  } catch {
    // The page may have navigated or closed.
  }
  return "";
}

async function runGuide(
  browser: Browser,
  entry: CatalogEntry,
  options: Required<Pick<CheckOptions, "baseUrl" | "guideBaseUrl" | "timeout">> & CheckOptions,
): Promise<Omit<CheckResult, "durationMs">> {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(options.timeout);
  let stepId = "";
  let guideId = entry.id;

  try {
    const guide = (await fetchJson(
      `${options.guideBaseUrl}/releases/${encodeURIComponent(entry.release)}/${encodeURIComponent(entry.id)}.json`,
    )) as Guide;
    guideId = guide.id;

    const start = rewriteStartUrl(guide.start.url, options.baseUrl);
    start.searchParams.set("trail", guide.id);
    start.searchParams.set("release", guide.release);

    await page.goto(start.toString(), { waitUntil: "domcontentloaded", timeout: options.timeout });
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.reload({ waitUntil: "domcontentloaded", timeout: options.timeout });
    await page.locator(".tg-panel").waitFor({ state: "visible", timeout: options.timeout });

    for (const [index, step] of guide.steps.entries()) {
      stepId = step.id;
      if (step.when) {
        const met = await waitForCondition(page, step.when, "timeoutMs" in step ? step.timeoutMs : undefined);
        if (!met) continue;
      }
      await runStep(page, step, index, guide.steps.length, guide.steps[index + 1], options.timeout, options.baseUrl);
    }

    await page.getByText("4lothru Guide Complete").waitFor({ state: "visible", timeout: options.timeout });

    return {
      id: guide.id,
      release: entry.release,
      application: guide.application,
      status: "passed",
      startUrl: start.toString(),
    };
  } catch (error) {
    const detail = await errorDetail(page);
    return {
      id: guideId,
      release: entry.release,
      application: entry.application,
      status: "failed",
      step: stepId || undefined,
      error: error instanceof Error ? error.message : String(error),
      detail: detail || undefined,
    };
  } finally {
    await context.close();
  }
}

async function loadChromium(): Promise<typeof import("@playwright/test").chromium> {
  try {
    const playwright = await import("@playwright/test");
    return playwright.chromium;
  } catch {
    throw new Error(
      'Guide checks need Playwright. Install it with "npm install --save-dev @playwright/test" and run "npx playwright install chromium".',
    );
  }
}

export async function runCheck(options: CheckOptions = {}): Promise<CheckResult[]> {
  const cwd = options.cwd ?? process.cwd();
  const config = loadCheckConfig(cwd);
  const env = (name: string): string | undefined => process.env[name]?.trim() || undefined;
  const baseUrl = options.baseUrl?.trim() || env("GUIDE_TARGET_BASE_URL") || config.baseUrl || "";
  const guideBaseUrl =
    options.guideBaseUrl?.trim() ||
    env("GUIDE_BASE_URL") ||
    config.guideBaseUrl ||
    `${baseUrl.replace(/\/$/, "")}/guides`;
  const application = options.application?.trim() || env("GUIDE_APPLICATION") || config.application || "";
  const release = options.release?.trim() || env("GUIDE_RELEASE") || "";
  const guide = options.guide?.trim() || env("GUIDE_ID") || "";
  const timeout =
    options.timeout ??
    Number(env("GUIDE_TIMEOUT_MS") ?? DEFAULT_TIMEOUT_MS);
  const json = options.json === true;

  const log = (message: string) => {
    if (json) console.error(message);
    else console.log(message);
  };

  if (!baseUrl) {
    throw new Error("Missing --base-url (or GUIDE_TARGET_BASE_URL / baseUrl in 4lothru.config.json).");
  }
  if (!Number.isFinite(timeout) || timeout <= 0) {
    throw new Error("--timeout must be a positive number of milliseconds.");
  }

  const guideBase = guideBaseUrl.replace(/\/$/, "");
  let catalog: unknown;
  try {
    catalog = await fetchJson(`${guideBase}/index.json`);
  } catch (error) {
    throw new Error(
      `Could not load the guide catalog from ${guideBase}/index.json: ${error instanceof Error ? error.message : error}`,
    );
  }

  if (!Array.isArray(catalog) || catalog.length === 0) {
    log("No guides found in the catalog.");
    if (json) process.stdout.write("[]\n");
    return [];
  }

  const entries = (catalog as CatalogEntry[]).filter(
    (entry) =>
      (!application || entry.application === application) &&
      (!release || entry.release === release) &&
      (!guide || entry.id === guide),
  );

  if (entries.length === 0) {
    throw new Error("No guides matched the requested filters.");
  }

  log(`Checking ${entries.length} guide(s) against ${baseUrl}…`);

  const chromium = await loadChromium();
  let browser: Browser;
  try {
    browser = await chromium.launch({ headless: !options.headed });
  } catch (error) {
    throw new Error(
      `Could not launch Chromium. Run "npx playwright install chromium" first. ${
        error instanceof Error ? error.message : error
      }`,
    );
  }

  const results: CheckResult[] = [];
  try {
    for (const entry of entries) {
      const started = Date.now();
      const result = await runGuide(browser, entry, { ...options, baseUrl, guideBaseUrl: guideBase, timeout });
      const complete = { ...result, durationMs: Date.now() - started };
      results.push(complete);

      if (complete.status === "passed") {
        log(`✓ ${complete.release}/${complete.id}`);
      } else {
        log(
          `✗ ${complete.release}/${complete.id}${complete.step ? ` (step "${complete.step}")` : ""}: ${complete.error}`,
        );
        if (complete.detail) log(`  ${complete.detail}`);
      }
    }
  } finally {
    await browser.close();
  }

  const failed = results.filter((result) => result.status !== "passed");
  if (json) {
    process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
  } else {
    console.log("");
    console.log(`${results.length} guide(s) checked: ${results.length - failed.length} passed, ${failed.length} failed.`);
  }

  if (failed.length > 0) process.exitCode = 1;
  return results;
}
