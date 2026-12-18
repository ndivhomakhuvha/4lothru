import { test, expect } from "@playwright/test";

test.describe("Conditional prerequisite steps", () => {
  test("skips login/setup steps when their condition is not met", async ({ page }) => {
    await page.route("**/guides/releases/2026.08.26/PAY-CONFIG.json", (route) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          id: "PAY-CONFIG",
          title: "Change a configuration",
          application: "demo-bank",
          release: "2026.08.26",
          start: { url: "http://localhost:3001/payments/new" },
          steps: [
            {
              id: "login-email",
              action: "input",
              target: { label: "Email" },
              value: "tester@example.com",
              setup: true,
              when: { present: { label: "Email" }, timeoutMs: 150 },
              instruction: "Sign in with your email.",
            },
            {
              id: "feature",
              action: "verify",
              target: { text: "New Payment" },
              instruction: "Verify that the New Payment configuration page is open.",
            },
          ],
        }),
      }),
    );

    await page.goto("http://localhost:3001/payments/new?trail=PAY-CONFIG&release=2026.08.26");
    await expect(page.locator(".tg-progress-text")).toHaveText("Step 2 of 2", { timeout: 5000 });
    await expect(page.locator(".tg-instruction")).toHaveText(
      "Verify that the New Payment configuration page is open.",
    );
  });
});
