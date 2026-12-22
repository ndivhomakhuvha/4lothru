import { existsSync, rmSync } from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";

test.describe("Viewer", () => {
  test("lists available guides and persists the recording setting", async ({ page }) => {
    await page.goto("http://localhost:5173/");

    await expect(page.getByRole("heading", { name: "Releases" })).toBeVisible();
    await expect(page.locator('a[href="/releases/2026.08.26"]')).toBeVisible();
    await page.getByRole("checkbox", { name: "Allow recording" }).check();
    await expect(page.getByRole("checkbox", { name: "Allow recording" })).toBeChecked();
    await page.reload();
    await expect(page.getByRole("checkbox", { name: "Allow recording" })).toBeChecked();
  });

  test("opens a release and feature before showing its guides", async ({ page }) => {
    await page.goto("http://localhost:5173/");
    await page.locator('a[href="/releases/2026.08.26"]').click();

    await expect(page.getByRole("heading", { name: "2026.08.26" })).toBeVisible();
    const feature = page.locator('a[href="/releases/2026.08.26/features/Payments"]');
    await expect(feature).toBeVisible();
    await feature.click();
    await expect(page.getByRole("heading", { name: "Payments" })).toBeVisible();
    await expect(page.locator('a[href="/g/2026.08.26/PAY-1245"]')).toBeVisible();
  });

  test("loads a guide and shows its metadata (spec #13)", async ({ page }) => {
    await page.goto("http://localhost:5173/g/2026.08.26/PAY-1245");

    await expect(page.getByRole("heading", { name: "Create a Payment" })).toBeVisible();
    await expect(page.getByText("2026.08.26")).toBeVisible();
    await expect(page.getByText("4 test steps")).toBeVisible();
    await expect(page.getByRole("button", { name: "Start Test" })).toBeVisible();
  });

  test("Start Test opens the configured application with guide and evidence params", async ({ page }) => {
    await page.goto("http://localhost:5173/g/2026.08.26/PAY-1245");
    const [popup] = await Promise.all([
      page.waitForEvent("popup"),
      page.getByRole("button", { name: "Start Test" }).click(),
    ]);

    expect(popup.url()).toMatch(/localhost:3001\/payments\/new\?.*trail=PAY-1245/);
    expect(popup.url()).toContain("release=2026.08.26");
    expect(popup.url()).toContain("evidence=1");
    expect(popup.url()).toContain("viewer=http%3A%2F%2Flocalhost%3A5173");
    expect(popup.url()).toContain("ticket=https%3A%2F%2Fjira.example.com%2Fbrowse%2FPAY-1245");
  });

  test("passes the recording setting to the target application", async ({ page }) => {
    await page.goto("http://localhost:5173/");
    const recording = page.getByRole("checkbox", { name: "Allow recording" });
    if (!(await recording.isChecked())) await recording.check();
    await page.goto("http://localhost:5173/g/2026.08.26/PAY-1245");
    const [popup] = await Promise.all([
      page.waitForEvent("popup"),
      page.getByRole("button", { name: "Start Test" }).click(),
    ]);

    expect(popup.url()).toMatch(/localhost:3001\/payments\/new\?.*recording=1/);
  });

  test("shows locally stored guide health on the release page", async ({ page }) => {
    await page.goto("http://localhost:5173/");
    await page.evaluate(async () => {
      await new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("4lothru-evidence", 1);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains("runs")) {
            db.createObjectStore("runs", { keyPath: "id" });
          }
        };
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction("runs", "readwrite");
          tx.objectStore("runs").put({
            id: "run-local-1",
            guideId: "PAY-1245",
            release: "2026.08.26",
            status: "failed",
            startedAt: "2026-09-01T00:00:00.000Z",
            steps: [{ stepId: "submit", stepIndex: 2, status: "failed", detail: "Target not found." }],
          });
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
        request.onerror = () => reject(request.error);
      });
    });
    await page.goto("http://localhost:5173/releases/2026.08.26/features/Payments");

    const guide = page.locator('a[href="/g/2026.08.26/PAY-1245"]');
    await expect(guide.getByText("Failed")).toBeVisible();
    await expect(guide.getByTitle(/runs passed/)).toBeVisible();
  });

  test("shows lifecycle status and links a superseded guide to its replacement", async ({ page }) => {
    await page.route("**/guides/releases/2026.08.26/PAY-1245.json", (route) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          id: "PAY-1245",
          title: "Create a Payment",
          application: "demo-bank",
          release: "2026.08.26",
          status: "superseded",
          supersededBy: { release: "2026.09.01", id: "PAY-1245" },
          start: { url: "http://localhost:3001/payments/new" },
          steps: [
            {
              id: "verify",
              action: "verify",
              target: { text: "Ready" },
              instruction: "Verify readiness.",
            },
          ],
        }),
      }),
    );
    await page.goto("http://localhost:5173/g/2026.08.26/PAY-1245");

    await expect(page.getByText("superseded", { exact: true })).toBeVisible();
    await expect(page.locator('a[href="/g/2026.09.01/PAY-1245"]')).toBeVisible();
  });

  test("shows a clear error for a guide that doesn't exist (spec #26)", async ({ page }) => {
    await page.goto("http://localhost:5173/g/2026.08.26/DOES-NOT-EXIST");
    await expect(page.getByRole("heading", { name: "4lothru Guide Not Found" })).toBeVisible();
  });

  test("distinguishes a guide server error from a missing guide", async ({ page }) => {
    await page.route("**/guides/releases/2026.08.26/PAY-1245.json", (route) =>
      route.fulfill({ status: 500 }),
    );
    await page.goto("http://localhost:5173/g/2026.08.26/PAY-1245");

    await expect(page.getByRole("heading", { name: "Unable to Load 4lothru Guide" })).toBeVisible();
    await expect(page.getByText("The guide server returned an error. Try again later.")).toBeVisible();
  });

  test("distinguishes a network error from a missing guide", async ({ page }) => {
    await page.route("**/guides/releases/2026.08.26/PAY-1245.json", (route) => route.abort("failed"));
    await page.goto("http://localhost:5173/g/2026.08.26/PAY-1245");

    await expect(page.getByRole("heading", { name: "Unable to Load 4lothru Guide" })).toBeVisible();
    await expect(
      page.getByText("A network error prevented this guide from loading. Check your connection and try again."),
    ).toBeVisible();
  });

  test("creates and deletes an empty release from the viewer", async ({ page }) => {
    const releaseName = "2099.06.06";
    const releaseDir = path.resolve("guides/releases", releaseName);
    rmSync(releaseDir, { recursive: true, force: true });
    try {
      await page.goto("http://localhost:5173/");
      await page.getByRole("button", { name: "Create release" }).click();
      await page.getByRole("textbox", { name: "Release name" }).fill(releaseName);
      await page.getByRole("button", { name: "Create", exact: true }).click();

      await expect(page).toHaveURL(/\/releases\/2099\.06\.06/);
      await expect(page.getByRole("heading", { name: releaseName })).toBeVisible();
      await expect(page.getByText("No features are available in this release.")).toBeVisible();
      expect(existsSync(releaseDir)).toBe(true);

      await page.goto("http://localhost:5173/");
      await expect(page.locator(`a[href="/releases/${releaseName}"]`)).toBeVisible();

      await page.goto(`http://localhost:5173/releases/${releaseName}`);
      page.once("dialog", (dialog) => void dialog.accept());
      await page.getByRole("button", { name: "Delete release" }).click();
      await expect(page).toHaveURL("http://localhost:5173/");
      await expect(page.locator(`a[href="/releases/${releaseName}"]`)).toHaveCount(0);
      expect(existsSync(releaseDir)).toBe(false);
    } finally {
      rmSync(releaseDir, { recursive: true, force: true });
    }
  });

  test("renames a release and deletes a locally imported guide", async ({ page }) => {
    const yaml = `id: LOCAL-1
title: Local guide
application: demo-bank
release: 2099.01.01
start:
  url: http://localhost:3001/payments/new
steps:
  - id: verify
    action: verify
    target:
      text: New Payment
    instruction: Verify the New Payment page is open.
`;
    await page.goto("http://localhost:5173/editor");
    await page.getByRole("textbox", { name: "Guide YAML or JSON" }).fill(yaml);
    await page.getByRole("button", { name: "Save to browser library" }).click();
    await expect(page).toHaveURL(/\/g\/2099\.01\.01\/LOCAL-1/);

    await page.goto("http://localhost:5173/releases/2099.01.01");
    await page.getByRole("button", { name: "Rename release" }).click();
    await page.getByRole("textbox", { name: "Release name" }).fill("2099.02.02");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(/\/releases\/2099\.02\.02/);
    await expect(page.getByRole("heading", { name: "2099.02.02" })).toBeVisible();
    await page.locator('a[href="/releases/2099.02.02/features/Local%20guide"]').click();
    await expect(page.locator('a[href="/g/2099.02.02/LOCAL-1"]')).toBeVisible();

    await page.locator('a[href="/g/2099.02.02/LOCAL-1"]').click();
    await expect(page.getByRole("heading", { name: "Local guide" })).toBeVisible();
    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "Delete guide" }).click();
    await expect(page).toHaveURL(/\/releases\/2099\.02\.02/);
    await expect(page.getByText("No features are available in this release.")).toBeVisible();
    await page.goto("http://localhost:5173/");
    await expect(page.locator('a[href="/releases/2099.02.02"]')).toHaveCount(0);
  });

  test("imports a recorded YAML guide and runs it without manual authoring", async ({ page }) => {
    const yaml = `id: IMPORTED-1
title: Imported guide
application: demo-bank
release: 2026.08.26
feature: Payments
ticket:
  id: PAY-9999
  url: https://jira.example.com/browse/PAY-9999
start:
  url: http://localhost:3001/payments/new
steps:
  - id: amount
    action: input
    target:
      label: Amount
    value: "500"
    instruction: Enter 500 into the amount field.
  - id: success
    action: verify
    target:
      text: New Payment
    instruction: Verify the New Payment page is open.
`;
    await page.goto("http://localhost:5173/editor");
    await page.getByRole("textbox", { name: "Guide YAML or JSON" }).fill(yaml);
    await page.getByRole("button", { name: "Save to browser library" }).click();

    await expect(page).toHaveURL(/\/g\/2026\.08\.26\/IMPORTED-1/);
    await expect(page.getByRole("heading", { name: "Imported guide" })).toBeVisible();
    await expect(page.locator('a[href="https://jira.example.com/browse/PAY-9999"]').first()).toBeVisible();

    const [popup] = await Promise.all([
      page.waitForEvent("popup"),
      page.getByRole("button", { name: "Start Test" }).click(),
    ]);
    await expect(popup.locator(".tg-panel")).toBeVisible();
    await expect(popup.locator(".tg-instruction")).toHaveText("Enter 500 into the amount field.");
  });
});
