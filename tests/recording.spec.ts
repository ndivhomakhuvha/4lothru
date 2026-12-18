import { test, expect } from "@playwright/test";

test.describe("Record a guide from the viewer", () => {
  test("opens the target app, records performed steps, and saves them as a guide", async ({ page }) => {
    await page.goto("http://localhost:5173/record");
    await page.getByLabel("Guide ID").fill("PAY-RECORDED-E2E");
    await page.getByLabel("Title").fill("Recorded payment E2E");
    await page.getByLabel("Feature (optional)").fill("Payments");
    await page.getByLabel("Ticket ID (optional)").fill("PAY-5555");
    await page.getByLabel("Ticket link (optional)").fill("https://jira.example.com/browse/PAY-5555");

    const [popup] = await Promise.all([
      page.waitForEvent("popup"),
      page.getByRole("button", { name: "Open application & record" }).click(),
    ]);

    await expect(popup.locator(".tg-recorder-bar")).toBeVisible();
    await expect(popup.locator(".tg-recorder-count")).toHaveText("0 steps");
    await expect(popup.locator(".tg-recorder-toggle")).toHaveText("Start recording");
    await popup.locator(".tg-recorder-toggle").click();
    await expect(popup.locator(".tg-recorder-toggle")).toHaveText("Pause");

    await popup.locator("#amount").fill("1000");
    await popup.locator("#amount").blur();
    await popup.getByRole("button", { name: "Beneficiary" }).click();
    await popup.getByRole("button", { name: "Submit Payment" }).click();

    await expect(page.locator(".record-step")).toHaveCount(3, { timeout: 10_000 });
    await expect(popup.locator(".tg-recorder-count")).toHaveText("3 steps");

    await page.getByRole("button", { name: "Stop & save" }).click();
    await expect(page.getByText(/Saved "Recorded payment E2E" to your browser library/)).toBeVisible({
      timeout: 10_000,
    });

    await page.getByRole("link", { name: "Open saved guide" }).click();
    await expect(page).toHaveURL(/\/g\/2026\.08\.26\/PAY-RECORDED-E2E/);
    await expect(page.getByRole("heading", { name: "Recorded payment E2E" })).toBeVisible();
    await expect(page.locator('a[href="https://jira.example.com/browse/PAY-5555"]').first()).toBeVisible();

    const [runPopup] = await Promise.all([
      page.waitForEvent("popup"),
      page.getByRole("button", { name: "Start Test" }).click(),
    ]);
    await expect(runPopup.locator(".tg-panel")).toBeVisible();
    await expect(runPopup.locator(".tg-progress-text")).toHaveText("Step 1 of 3");
    await runPopup.locator("#amount").fill("1000");
    await runPopup.locator("#amount").blur();
    await expect(runPopup.locator(".tg-progress-text")).toHaveText("Step 2 of 3");
  });
});

test.describe("Record a guide stop controls", () => {
  test("saves when Stop & save is clicked in the application recorder bar", async ({ page }) => {
    await page.goto("http://localhost:5173/record");
    await page.getByLabel("Guide ID").fill("PAY-RECORDED-BAR");
    await page.getByLabel("Title").fill("Recorded from bar");
    const [popup] = await Promise.all([
      page.waitForEvent("popup"),
      page.getByRole("button", { name: "Open application & record" }).click(),
    ]);
    await expect(popup.locator(".tg-recorder-bar")).toBeVisible();
    await popup.locator(".tg-recorder-toggle").click();
    await popup.locator("#amount").fill("250");
    await popup.locator("#amount").blur();
    await expect(page.locator(".record-step")).toHaveCount(1, { timeout: 10_000 });

    await popup.locator(".tg-recorder-stop").click();
    await expect(popup.locator(".tg-recorder-bar")).toContainText("saved as PAY-RECORDED-BAR");
    await expect(page.getByText(/Saved "Recorded from bar" to your browser library/)).toBeVisible({
      timeout: 10_000,
    });
  });

  test("auto-saves the draft when the application tab is closed", async ({ page }) => {
    await page.goto("http://localhost:5173/record");
    await page.getByLabel("Guide ID").fill("PAY-RECORDED-CLOSE");
    await page.getByLabel("Title").fill("Recorded on close");
    const [popup] = await Promise.all([
      page.waitForEvent("popup"),
      page.getByRole("button", { name: "Open application & record" }).click(),
    ]);
    await expect(popup.locator(".tg-recorder-bar")).toBeVisible();
    await popup.locator(".tg-recorder-toggle").click();
    await popup.locator("#amount").fill("500");
    await popup.locator("#amount").blur();
    await expect(page.locator(".record-step")).toHaveCount(1, { timeout: 10_000 });

    await popup.close();
    await expect(page.getByText(/Saved "Recorded on close" to your browser library/)).toBeVisible({
      timeout: 10_000,
    });
  });
});

test.describe("Prerequisite login/setup before recording", () => {
  test("starts at the page where recording begins and supports pause/undo", async ({ page }) => {
    await page.goto("http://localhost:5173/record");
    await page.getByLabel("Guide ID").fill("PAY-CONFIG-FEATURE");
    await page.getByLabel("Title").fill("Config feature after login");
    await page.getByLabel("Application start URL").fill("http://localhost:3001/");
    const [popup] = await Promise.all([
      page.waitForEvent("popup"),
      page.getByRole("button", { name: "Open application & record" }).click(),
    ]);
    await expect(popup.locator(".tg-recorder-bar")).toBeVisible();
    await expect(popup.locator(".tg-recorder-toggle")).toHaveText("Start recording");

    // Simulate logging in / navigating to the feature page before recording starts.
    await popup.goto("http://localhost:3001/payments/new");
    await expect(popup.locator(".tg-recorder-bar")).toBeVisible();
    await expect(popup.locator(".tg-recorder-toggle")).toHaveText("Start recording");
    await popup.locator(".tg-recorder-toggle").click();
    await expect(popup.locator(".tg-recorder-toggle")).toHaveText("Pause");

    await popup.locator("#amount").fill("100");
    await popup.locator("#amount").blur();
    await expect(page.locator(".record-step")).toHaveCount(1);

    // Pause so unrelated clicks are not captured, and undo a mistaken step.
    await popup.locator(".tg-recorder-toggle").click();
    await expect(popup.locator(".tg-recorder-toggle")).toHaveText("Resume");
    await popup.getByRole("button", { name: "Beneficiary" }).click();
    await expect(page.locator(".record-step")).toHaveCount(1);
    await popup.locator(".tg-recorder-toggle").click();
    await popup.getByRole("button", { name: "Beneficiary" }).click();
    await expect(page.locator(".record-step")).toHaveCount(2);
    await popup.locator(".tg-recorder-undo").click();
    await expect(page.locator(".record-step")).toHaveCount(1);

    await page.getByRole("button", { name: "Stop & save" }).click();
    await expect(page.getByText(/Saved "Config feature after login"/)).toBeVisible({ timeout: 10_000 });
  });
});
