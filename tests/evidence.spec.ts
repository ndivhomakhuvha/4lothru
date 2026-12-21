import { existsSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";

const EVIDENCE_ROOT = path.resolve("evidence");

function listSharedEvidenceFiles(directory: string): string[] {
  if (!existsSync(directory)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(directory)) {
    const fullPath = path.join(directory, entry);
    if (statSync(fullPath).isDirectory()) files.push(...listSharedEvidenceFiles(fullPath));
    else files.push(fullPath);
  }
  return files;
}

const baselineSharedFiles = new Set(listSharedEvidenceFiles(EVIDENCE_ROOT));

// Runs captured by these tests are auto-persisted into evidence/ so copied
// links work in a private window; remove only the files created by the tests.
test.afterAll(() => {
  for (const file of listSharedEvidenceFiles(EVIDENCE_ROOT)) {
    if (!baselineSharedFiles.has(file)) rmSync(file, { force: true });
  }
  const removeEmptyDirectories = (directory: string): void => {
    if (!existsSync(directory)) return;
    for (const entry of readdirSync(directory)) {
      const fullPath = path.join(directory, entry);
      if (statSync(fullPath).isDirectory()) removeEmptyDirectories(fullPath);
    }
    if (directory !== EVIDENCE_ROOT && readdirSync(directory).length === 0) rmSync(directory, { recursive: true });
  };
  removeEmptyDirectories(EVIDENCE_ROOT);
});

test.describe("Evidence capture and self-healing", () => {
  test("captures screenshots for a feature, links its ticket, and stores them in the viewer", async ({
    page,
    browser,
  }) => {
    await page.goto("http://localhost:5173/g/2026.08.26/PAY-1245");
    const [popup] = await Promise.all([
      page.waitForEvent("popup"),
      page.getByRole("button", { name: "Start Test" }).click(),
    ]);

    await expect(popup.locator(".tg-progress-text")).toHaveText("Step 1 of 4");
    await popup.locator("#amount").fill("1000");
    await popup.locator("#amount").blur();
    await expect(popup.locator(".tg-progress-text")).toHaveText("Step 2 of 4");
    await popup.getByRole("button", { name: "Beneficiary" }).click();
    await expect(popup.locator(".tg-progress-text")).toHaveText("Step 3 of 4");
    await popup.getByRole("button", { name: "Submit Payment" }).click();
    await expect(popup.locator(".tg-progress-text")).toHaveText("Step 4 of 4");
    await popup.locator(".tg-next-btn").click();
    await expect(popup.getByText("4lothru Guide Complete")).toBeVisible();

    // Wait until the viewer page has received the complete evidence run.
    await expect
      .poll(
        async () =>
          page.evaluate(async () => {
            return new Promise<boolean>((resolve) => {
              const request = indexedDB.open("4lothru-evidence", 1);
              request.onerror = () => resolve(false);
              request.onsuccess = () => {
                const db = request.result;
                if (!db.objectStoreNames.contains("runs")) {
                  resolve(false);
                  return;
                }
                const tx = db.transaction("runs", "readonly");
                const getAll = tx.objectStore("runs").getAll();
                getAll.onsuccess = () => {
                  const runs = getAll.result as Array<{
                    guideId?: string;
                    status?: string;
                    completionScreenshot?: string;
                    steps?: unknown[];
                  }>;
                  resolve(
                    runs.some(
                      (run) =>
                        run.guideId === "PAY-1245" &&
                        run.status === "passed" &&
                        Boolean(run.completionScreenshot) &&
                        (run.steps?.length ?? 0) === 4 &&
                        (run.steps as Array<{ screenshot?: string }>).every((step) => Boolean(step.screenshot)),
                    ),
                  );
                };
              };
            });
          }),
        { timeout: 15_000 },
      )
      .toBe(true);

    // Clicking Exit on the completion screen records that final screen before
    // returning the tester to the viewer's evidence page.
    await popup.getByRole("button", { name: "Exit" }).click();
    await expect(popup).toHaveURL(/\/g\/2026\.08\.26\/PAY-1245\/evidence\?run=/);
    const runId = new URL(popup.url()).searchParams.get("run")!;
    expect(runId).toBeTruthy();

    await page.goto("http://localhost:5173/g/2026.08.26/PAY-1245/evidence?run=latest");
    await expect(page.getByRole("heading", { name: "Create a Payment", exact: true })).toBeVisible();
    await expect(page.locator(".evidence-step")).toHaveCount(4);
    await expect(page.locator(".evidence-step img")).toHaveCount(4);
    await expect(page.locator(".evidence-completion img")).toHaveCount(1);
    await expect(page.locator('a[href="https://jira.example.com/browse/PAY-1245"]').first()).toBeVisible();
    await expect(page.getByText("feature: Payments")).toBeVisible();

    // The same guide/run evidence links work in a fresh private-like browser
    // context without the original browser's IndexedDB or localStorage.
    await expect
      .poll(async () => {
        const response = await page.request.get(
          `http://localhost:5173/shared-evidence/2026.08.26/PAY-1245/${runId}.json`,
        );
        return response.status();
      })
      .toBe(200);

    const privateContext = await browser.newContext();
    try {
      const privatePage = await privateContext.newPage();
      await privatePage.goto(
        `http://localhost:5173/g/2026.08.26/PAY-1245/evidence?run=${encodeURIComponent(runId)}`,
      );
      await expect(privatePage.getByRole("heading", { name: "Create a Payment", exact: true })).toBeVisible();
      await expect(privatePage.locator(".evidence-step")).toHaveCount(4);
      await expect(privatePage.locator(".evidence-completion img")).toHaveCount(1);

      await privatePage.goto(
        `http://localhost:5173/shared-evidence/2026.08.26/PAY-1245/${encodeURIComponent(runId)}`,
      );
      await expect(privatePage.getByRole("heading", { name: "Create a Payment", exact: true })).toBeVisible();
      await expect(privatePage.locator(".evidence-step")).toHaveCount(4);
    } finally {
      await privateContext.close();
    }
  });

  test("self-heals a step when the target label changed", async ({ page }) => {
    await page.route("**/guides/releases/2026.08.26/PAY-1245.json", (route) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          id: "PAY-1245",
          title: "Create a Payment",
          application: "demo-bank",
          release: "2026.08.26",
          start: { url: "http://localhost:3001/payments/new" },
          steps: [
            {
              id: "amount",
              action: "input",
              target: { label: "Payment amount", fingerprint: { tag: "input", label: "Amount", id: "amount" } },
              value: "1000",
              instruction: "Enter the payment amount.",
            },
          ],
        }),
      }),
    );

    await page.goto("http://localhost:3001/payments/new?trail=PAY-1245&release=2026.08.26");
    await expect(page.locator(".tg-healing-note")).toBeVisible();
    await expect(page.locator("#amount")).toBeEditable();
  });
});
