import { expect, test, type AriaRole, type Locator, type Page } from "@playwright/test";
import type { Guide, GuideStep, Target } from "@4lothru/guide-schema";

// GitHub Actions exports unset workflow variables as empty strings, so treat
// both undefined and blank values as "use the local default".
function envOrDefault(name: string, fallback: string): string {
  return process.env[name]?.trim() || fallback;
}

const VIEWER_URL = envOrDefault("GUIDE_BASE_URL", "http://localhost:5173").replace(/\/$/, "");
const SUPPORTED_APP_ORIGINS = new Set(
  envOrDefault("GUIDE_TARGET_ORIGINS", "http://localhost:3001")
    .split(",")
    .map((origin) => origin.trim().replace(/\/$/, ""))
    .filter(Boolean),
);
const APPLICATION_FILTER = envOrDefault("GUIDE_APPLICATION", "");
const RELEASE_FILTER = envOrDefault("GUIDE_RELEASE", "");
const GUIDE_FILTER = envOrDefault("GUIDE_ID", "");

function targetLocator(page: Page, target: Target): Locator {
  if (target.testId) return page.getByTestId(target.testId);
  if (target.role && target.name) {
    return page.getByRole(target.role as AriaRole, { name: target.name });
  }
  if (target.label) return page.getByLabel(target.label);
  if (target.text) return page.getByText(target.text, { exact: true });
  if (target.selector) return page.locator(target.selector);
  throw new Error("Guide target has no supported locator strategy.");
}

function stepTarget(step: GuideStep): Target | undefined {
  return "target" in step ? step.target : undefined;
}

async function waitForStepTransition(page: Page, index: number, total: number): Promise<void> {
  if (index >= total - 1) {
    await expect(page.getByText("4lothru Guide Complete")).toBeVisible();
    return;
  }
  // Step transitions wait for the evidence screenshot before advancing, and
  // the next step renders a locating state before its controls are attached.
  await expect(page.locator(".tg-progress-text")).not.toHaveText(`Step ${index + 1} of ${total}`, {
    timeout: 10_000,
  });
  await expect(page.locator(".tg-next-btn")).toBeVisible({ timeout: 10_000 });
}

async function advanceIfNeeded(
  page: Page,
  step: GuideStep,
  nextStep: GuideStep | undefined,
  index: number,
  total: number,
): Promise<void> {
  const next = page.locator(".tg-next-btn");
  if ("autoAdvance" in step && step.autoAdvance) {
    if (index < total - 1) {
      const nextTarget = nextStep && stepTarget(nextStep);
      if (nextTarget) {
        await expect(targetLocator(page, nextTarget).first()).toBeVisible({ timeout: 10_000 });
      } else {
        await expect(page.getByText(`Step ${index + 2} of ${total}`)).toBeVisible();
      }
    }
    await waitForStepTransition(page, index, total);
    return;
  }

  await expect(next).toBeEnabled();
  await next.click();
  await waitForStepTransition(page, index, total);
}

async function runGuide(page: Page, guide: Guide): Promise<void> {
  for (const [index, step] of guide.steps.entries()) {
    await test.step(`step ${index + 1}: ${step.id}`, async () => {
      const target = stepTarget(step);
      if (target) {
        const locator = targetLocator(page, target).first();
        await expect(locator).toBeVisible({ timeout: 10_000 });

        if (step.action === "click") {
          await locator.click({ force: true });
        } else if (step.action === "input") {
          await locator.fill(step.value);
          // Input/select auto-advance waits for the field's change event, like
          // a real tester leaving the field, so blur after filling.
          await locator.blur();
        } else if (step.action === "select") {
          await locator.selectOption(step.value);
          await locator.blur();
        }
      }

      await advanceIfNeeded(page, step, guide.steps[index + 1], index, guide.steps.length);
    });
  }

  await expect(page.getByText("4lothru Guide Complete")).toBeVisible();
}

test("all configured guides complete against their configured application", async ({ page, request }) => {
  const catalogResponse = await request.get(`${VIEWER_URL}/guides/index.json`);
  expect(catalogResponse.ok()).toBeTruthy();
  const catalog = (await catalogResponse.json()) as Array<{
    id: string;
    release: string;
    application: string;
    startUrl: string;
  }>;

  const selectedGuides = catalog.filter(
    (guide) =>
      (!APPLICATION_FILTER || guide.application === APPLICATION_FILTER) &&
      (!RELEASE_FILTER || guide.release === RELEASE_FILTER) &&
      (!GUIDE_FILTER || guide.id === GUIDE_FILTER),
  );

  const supportedGuides = selectedGuides.filter((guide) =>
    SUPPORTED_APP_ORIGINS.has(new URL(guide.startUrl).origin),
  );
  expect(supportedGuides.length).toBeGreaterThan(0);

  for (const entry of selectedGuides) {
    const origin = new URL(entry.startUrl).origin;
    if (!SUPPORTED_APP_ORIGINS.has(origin)) {
      console.warn(`Skipping ${entry.release}/${entry.id}: application origin ${origin} is not configured.`);
      continue;
    }

    await test.step(`${entry.release}/${entry.id}`, async () => {
      const guideResponse = await request.get(
        `${VIEWER_URL}/guides/releases/${encodeURIComponent(entry.release)}/${encodeURIComponent(entry.id)}.json`,
      );
      expect(guideResponse.ok()).toBeTruthy();
      const guide = (await guideResponse.json()) as Guide;
      const startUrl = new URL(guide.start.url);
      startUrl.searchParams.set("trail", guide.id);
      startUrl.searchParams.set("release", guide.release);

      await page.goto(startUrl.toString());
      await page.evaluate(() => {
        localStorage.clear();
        sessionStorage.clear();
      });
      await page.reload();
      await runGuide(page, guide);
    });
  }
});
