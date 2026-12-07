import { test, expect, type Page } from "@playwright/test";

const GUIDE_URL = "http://localhost:3001/payments/new?trail=PAY-1245&release=2026.08.26";

/** Enter an amount and leave the field, which is what triggers autoAdvance. */
async function enterAmount(page: Page, value: string): Promise<void> {
  const amount = page.locator("#amount");
  await amount.fill(value);
  await amount.blur();
}

test.describe("Demo app — PAY-1245 guided flow", () => {
  test("SDK detects the guide and highlights the first target (spec #5, #6, #7)", async ({ page }) => {
    await page.goto(GUIDE_URL);

    await expect(page.locator(".tg-panel")).toBeVisible();
    await expect(page.locator(".tg-progress-text")).toHaveText("Step 1 of 4");
    await expect(page.locator(".tg-instruction")).toHaveText("Enter 1000 into the amount field.");
    await expect(page.locator(".tg-spotlight")).toBeVisible();

    const spotlightBox = await page.locator(".tg-spotlight").boundingBox();
    const amountBox = await page.locator("#amount").boundingBox();
    expect(spotlightBox).not.toBeNull();
    expect(amountBox).not.toBeNull();
    expect(Math.abs(spotlightBox!.x - amountBox!.x)).toBeLessThan(20);
  });

  test("blocks interaction outside the highlighted target", async ({ page }) => {
    await page.goto(GUIDE_URL);

    const dashboard = page.getByRole("link", { name: "Dashboard" });
    const dashboardBox = await dashboard.boundingBox();
    expect(dashboardBox).not.toBeNull();

    await page.mouse.click(dashboardBox!.x + 5, dashboardBox!.y + 5);
    await expect(page).toHaveURL(/\/payments\/new/);
  });

  test("accepts any value the input allows instead of the guide's sample value", async ({ page }) => {
    await page.goto(GUIDE_URL);

    await expect(page.locator(".tg-progress-text")).toHaveText("Step 1 of 4");
    await expect(page.locator(".tg-next-btn")).toBeDisabled();

    await enterAmount(page, "999");
    await expect(page.locator(".tg-progress-text")).toHaveText("Step 2 of 4");
    await expect(page.locator(".tg-instruction")).toHaveText("Select the beneficiary.");
  });

  test("blocks values the field's own validation rejects", async ({ page }) => {
    await page.goto(GUIDE_URL);

    await page.locator("#amount").evaluate((element: HTMLInputElement) => {
      element.required = true;
      element.pattern = "[0-9]+(\\.[0-9]{1,2})?";
    });

    await enterAmount(page, "not-a-number");
    await expect(page.locator(".tg-next-btn")).toBeDisabled();
    await expect(page.locator(".tg-progress-text")).toHaveText("Step 1 of 4");

    await enterAmount(page, "12.50");
    await expect(page.locator(".tg-progress-text")).toHaveText("Step 2 of 4");
  });

  test("honours exactValue when a test needs the guide's precise entry", async ({ page }) => {
    await page.route("**/guides/releases/2026.08.26/PAY-1245.json", async (route) => {
      await route.fulfill({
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
              target: { label: "Amount" },
              value: "1000",
              exactValue: true,
              autoAdvance: true,
              instruction: "Enter 1000 into the amount field.",
            },
            {
              id: "beneficiary",
              action: "click",
              target: { text: "Beneficiary" },
              instruction: "Select the beneficiary.",
            },
          ],
        }),
      });
    });

    await page.goto(GUIDE_URL);

    await enterAmount(page, "999");
    await expect(page.locator(".tg-next-btn")).toBeDisabled();
    await expect(page.locator(".tg-progress-text")).toHaveText("Step 1 of 2");

    await enterAmount(page, "1000");
    await expect(page.locator(".tg-progress-text")).toHaveText("Step 2 of 2");
  });

  test("resumes the current step after a reload", async ({ page }) => {
    await page.goto(GUIDE_URL);
    await enterAmount(page, "1000");
    await expect(page.locator(".tg-progress-text")).toHaveText("Step 2 of 4");

    await page.reload();

    await expect(page.locator(".tg-progress-text")).toHaveText("Step 2 of 4");
    await expect(page.locator(".tg-instruction")).toHaveText("Select the beneficiary.");
  });

  test("completes the full guide end to end (spec #10-16)", async ({ page }) => {
    await page.goto(GUIDE_URL);

    // Step 1: input the amount and automatically advance.
    await expect(page.locator(".tg-instruction")).toHaveText("Enter 1000 into the amount field.");
    await enterAmount(page, "1000");

    // Step 2: select the beneficiary and automatically advance.
    await expect(page.locator(".tg-instruction")).toHaveText("Select the beneficiary.");
    await page.getByRole("button", { name: "Beneficiary" }).click();
    await expect(page.getByText("Selected: Jane Doe")).toBeVisible();

    // Step 3: submit the payment and automatically advance through SPA navigation.
    await expect(page.locator(".tg-instruction")).toHaveText("Submit the payment.");
    await page.getByRole("button", { name: "Submit Payment" }).click();

    // Step 4: verify the dynamically-rendered success message, reached via SPA navigation.
    await expect(page.locator(".tg-progress-text")).toHaveText("Step 4 of 4");
    await expect(page.locator(".tg-instruction")).toHaveText("Verify that the payment was successful.");
    await expect(page).toHaveURL(/\/payments\/success/);
    await expect(page.getByRole("heading", { name: "Payment successful" })).toBeVisible();
    await expect(page.locator(".tg-spotlight")).toBeVisible();

    // Finish the guide.
    await expect(page.locator(".tg-next-btn")).toHaveText("Finish");
    await expect(page.locator(".tg-next-btn")).toBeEnabled();
    await page.locator(".tg-next-btn").click();

    await expect(page.getByText("4lothru Guide Complete")).toBeVisible();
    await expect(page.getByText("4 of 4 steps completed.")).toBeVisible();

    await page.getByRole("button", { name: "Restart" }).click();
    await expect(page).toHaveURL(/\/payments\/new\?trail=PAY-1245&release=2026\.08\.26/);
    await expect(page.locator(".tg-progress-text")).toHaveText("Step 1 of 4");
    await expect(page.locator(".tg-instruction")).toHaveText("Enter 1000 into the amount field.");
  });

  test("automatically advances after completing autoAdvance steps", async ({ page }) => {
    await page.goto(GUIDE_URL);

    await enterAmount(page, "1000");
    await expect(page.locator(".tg-progress-text")).toHaveText("Step 2 of 4");
    await expect(page.locator(".tg-instruction")).toHaveText("Select the beneficiary.");

    await page.getByRole("button", { name: "Beneficiary" }).click();
    await expect(page.locator(".tg-progress-text")).toHaveText("Step 3 of 4");
    await expect(page.locator(".tg-instruction")).toHaveText("Submit the payment.");
  });
});
